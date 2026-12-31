import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Flame,
  FolderPlus,
  ImagePlus,
  Layers,
  Pencil,
  Plus,
  Power,
  Radio,
  RotateCcw,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  STORE_CATALOG_CATEGORIES,
  SUGGESTED_EXTRA_CATALOGS,
} from '../data/storeDefaults';
import type { LiveSaleConfig, Product, StoreSettings } from '../types';

interface CatalogAndLiveSalePanelProps {
  storeSettings: StoreSettings;
  products: Product[];
  isFullAdmin: boolean;
  onNotify: (msg: string) => void;
  onQuickAddProductToCategory?: (category: string) => void;
  onEditProduct?: (product: Product) => void;
}

function toDatetimeLocalValue(iso?: string): string {
  if (!iso) {
    const fallback = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return toLocalInputString(fallback);
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return toLocalInputString(new Date(Date.now() + 24 * 60 * 60 * 1000));
  }
  return toLocalInputString(parsed);
}

function toLocalInputString(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function compressImageToDataUrl(
  file: File,
  maxDim = 360,
  quality = 0.65
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable'));
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Invalid image file'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

function isSafeImageSrc(src: string): boolean {
  const trimmed = src.trim();
  return (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('data:image/')
  );
}

export const CatalogAndLiveSalePanel: React.FC<CatalogAndLiveSalePanelProps> = ({
  storeSettings,
  products,
  isFullAdmin,
  onNotify,
  onQuickAddProductToCategory,
  onEditProduct,
}) => {
  const activeCatalogs = useMemo<string[]>(() => {
    const list = storeSettings.catalogs?.filter((c) => c && c.trim().length >= 2);
    return list && list.length > 0 ? list : [...STORE_CATALOG_CATEGORIES];
  }, [storeSettings.catalogs]);

  const catalogImages = useMemo<Record<string, string>>(
    () => storeSettings.catalogImages || {},
    [storeSettings.catalogImages]
  );

  const productsByCategory = useMemo(() => {
    const map: Record<string, Product[]> = {};
    products.forEach((p) => {
      const cat = p.category || 'Saree';
      if (!map[cat]) map[cat] = [];
      map[cat].push(p);
    });
    return map;
  }, [products]);

  const productCounts = useMemo(() => {
    const map: Record<string, number> = {};
    Object.entries(productsByCategory).forEach(([cat, items]) => {
      map[cat] = items.length;
    });
    return map;
  }, [productsByCategory]);

  const suggestedToAdd = useMemo(() => {
    const lower = new Set(activeCatalogs.map((c) => c.toLowerCase()));
    return SUGGESTED_EXTRA_CATALOGS.filter((c) => !lower.has(c.toLowerCase()));
  }, [activeCatalogs]);

  // Catalog Add/Remove controls
  const [quickAddSelect, setQuickAddSelect] = useState<string>('');
  const [customCatalogInput, setCustomCatalogInput] = useState('');
  const [removeSelect, setRemoveSelect] = useState<string>('');
  const [pendingConfirmRemove, setPendingConfirmRemove] = useState<string | null>(null);
  const [savingCatalogs, setSavingCatalogs] = useState(false);

  // Category-wise photo & product controls
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);
  const [urlDraftByCat, setUrlDraftByCat] = useState<Record<string, string>>({});
  const [confirmRemoveProdId, setConfirmRemoveProdId] = useState<string | null>(null);
  const [busyProdId, setBusyProdId] = useState<string | null>(null);

  useEffect(() => {
    if (!suggestedToAdd.includes(quickAddSelect as (typeof SUGGESTED_EXTRA_CATALOGS)[number])) {
      setQuickAddSelect(suggestedToAdd[0] || '');
    }
  }, [suggestedToAdd, quickAddSelect]);

  useEffect(() => {
    if (!activeCatalogs.includes(removeSelect)) {
      setRemoveSelect(activeCatalogs[activeCatalogs.length - 1] || '');
    }
  }, [activeCatalogs, removeSelect]);

  // Live Sale Creator controls
  const existingSale = storeSettings.liveSale;
  const [saleTitle, setSaleTitle] = useState(
    existingSale?.title || 'Festive Kurti & Plazo Live Sale'
  );
  const [discountLabel, setDiscountLabel] = useState(
    existingSale?.discountLabel || 'FLAT ₹500 OFF'
  );
  const [targetCatalog, setTargetCatalog] = useState(
    existingSale?.targetCatalog || 'All'
  );
  const [couponCode, setCouponCode] = useState(
    existingSale?.couponCode || 'SARIKA500'
  );
  const [endsAtLocal, setEndsAtLocal] = useState(
    toDatetimeLocalValue(existingSale?.endsAtIso)
  );
  const [bannerNote, setBannerNote] = useState(
    existingSale?.bannerNote || 'Limited handloom stock · Same-day Satna rider dispatch'
  );
  const [savingSale, setSavingSale] = useState(false);

  useEffect(() => {
    if (!existingSale) return;
    setSaleTitle(existingSale.title || 'Festive Live Sale');
    setDiscountLabel(existingSale.discountLabel || 'FLAT ₹500 OFF');
    setTargetCatalog(existingSale.targetCatalog || 'All');
    setCouponCode(existingSale.couponCode || '');
    setEndsAtLocal(toDatetimeLocalValue(existingSale.endsAtIso));
    setBannerNote(existingSale.bannerNote || '');
  }, [
    existingSale?.active,
    existingSale?.title,
    existingSale?.discountLabel,
    existingSale?.targetCatalog,
    existingSale?.couponCode,
    existingSale?.endsAtIso,
    existingSale?.bannerNote,
  ]);

  const isLiveNow = Boolean(
    existingSale?.active &&
      (!existingSale.endsAtIso ||
        new Date(existingSale.endsAtIso).getTime() > Date.now())
  );

  const buildBaseSettingsPayload = () => {
    const payload: Record<string, unknown> = {
      storeName: (storeSettings.storeName || 'SARI-KA').trim().slice(0, 80),
      tagline: (storeSettings.tagline || '').trim().slice(0, 160),
      address: (storeSettings.address || 'Satna (M.P.) 485001').trim().slice(0, 240),
      phone: (storeSettings.phone || '7028984796').trim().slice(0, 20),
      upiId: (storeSettings.upiId || '7028984796@upi').trim().slice(0, 80),
      logoUrl: storeSettings.logoUrl || '',
      returnPolicy: (storeSettings.returnPolicy || '').trim().slice(0, 1500),
      instagramHandle: (storeSettings.instagramHandle || '').trim().slice(0, 80),
      whatsappNumber: (storeSettings.whatsappNumber || '').trim().slice(0, 20),
      catalogs: activeCatalogs,
      updatedAt: serverTimestamp(),
    };
    if (Object.keys(catalogImages).length > 0) {
      payload.catalogImages = catalogImages;
    }
    if (storeSettings.liveSale) {
      payload.liveSale = storeSettings.liveSale;
    }
    if (storeSettings.whatsappAutomation) {
      payload.whatsappAutomation = storeSettings.whatsappAutomation;
    }
    if (storeSettings.proSuite) {
      payload.proSuite = storeSettings.proSuite;
    }
    return payload;
  };

  const persistCatalogsAndImages = async (
    nextCatalogs: string[],
    nextImages: Record<string, string>,
    toastMessage: string
  ) => {
    if (!isFullAdmin) {
      onNotify('Only Full Administrators can update store catalogs or cover pictures.');
      return;
    }
    // Trim images map to only active catalogs & cap at 30 entries
    const cleanImages: Record<string, string> = {};
    Object.entries(nextImages).forEach(([k, v]) => {
      if (v && isSafeImageSrc(v) && Object.keys(cleanImages).length < 30) {
        cleanImages[k] = v;
      }
    });

    setSavingCatalogs(true);
    try {
      const payload = buildBaseSettingsPayload();
      payload.catalogs = nextCatalogs.slice(0, 30);
      if (Object.keys(cleanImages).length > 0) {
        payload.catalogImages = cleanImages;
      } else {
        delete payload.catalogImages;
      }
      await setDoc(doc(db, 'storeSettings', 'main'), payload);
      setPendingConfirmRemove(null);
      onNotify(toastMessage);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'storeSettings/main');
    } finally {
      setSavingCatalogs(false);
    }
  };

  const handleAddCatalog = async (rawName: string) => {
    const trimmed = rawName.trim().slice(0, 40);
    if (trimmed.length < 2) {
      onNotify('Enter a catalog name with at least 2 characters.');
      return;
    }
    if (activeCatalogs.length >= 30) {
      onNotify('Maximum of 30 catalogs reached. Remove an unused catalog first.');
      return;
    }
    const exists = activeCatalogs.some((c) => c.toLowerCase() === trimmed.toLowerCase());
    if (exists) {
      onNotify(`"${trimmed}" is already in your active catalogs.`);
      return;
    }
    const next = [...activeCatalogs, trimmed];
    setCustomCatalogInput('');
    await persistCatalogsAndImages(
      next,
      catalogImages,
      `Added "${trimmed}" catalog across Admin & Customer store.`
    );
  };

  const requestRemoveCatalog = (catName: string) => {
    if (!catName) return;
    if (activeCatalogs.length <= 1) {
      onNotify('At least 1 active catalog is required.');
      return;
    }
    const count = productCounts[catName] || 0;
    if (count > 0 && pendingConfirmRemove !== catName) {
      setPendingConfirmRemove(catName);
      return;
    }
    const next = activeCatalogs.filter((c) => c !== catName);
    const nextImages = { ...catalogImages };
    delete nextImages[catName];
    void persistCatalogsAndImages(next, nextImages, `Removed "${catName}" from catalog menus.`);
  };

  const handleUploadCatalogPhoto = async (catName: string, file: File | null) => {
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file, 360, 0.65);
      const nextImages = { ...catalogImages, [catName]: dataUrl };
      await persistCatalogsAndImages(
        activeCatalogs,
        nextImages,
        `Updated cover picture for "${catName}".`
      );
    } catch {
      onNotify('Could not process that image. Please select a PNG, JPG, or WebP file.');
    }
  };

  const handleSaveCatalogPhotoUrl = async (catName: string) => {
    const raw = (urlDraftByCat[catName] || '').trim();
    if (!isSafeImageSrc(raw)) {
      onNotify('Enter a valid image URL starting with https:// or /');
      return;
    }
    const nextImages = { ...catalogImages, [catName]: raw.slice(0, 2000) };
    setUrlDraftByCat((prev) => ({ ...prev, [catName]: '' }));
    await persistCatalogsAndImages(
      activeCatalogs,
      nextImages,
      `Updated cover picture for "${catName}".`
    );
  };

  const handleResetCatalogPhoto = async (catName: string) => {
    const nextImages = { ...catalogImages };
    delete nextImages[catName];
    await persistCatalogsAndImages(
      activeCatalogs,
      nextImages,
      `Reset "${catName}" cover picture to automatic product image.`
    );
  };

  const handleUploadProductPhoto = async (product: Product, file: File | null) => {
    if (!file) return;
    setBusyProdId(product.id);
    try {
      const dataUrl = await compressImageToDataUrl(file, 720, 0.72);
      const nextGallery = [
        dataUrl,
        ...(product.galleryImages || []).slice(1, 6),
      ];
      await updateDoc(doc(db, 'products', product.id), {
        imageUrl: dataUrl,
        galleryImages: nextGallery,
        updatedAt: serverTimestamp(),
      });
      onNotify(`Updated picture for "${product.name}".`);
    } catch (err) {
      if (err instanceof Error && err.message.includes('image')) {
        onNotify('Invalid image file. Try a PNG, JPG, or WebP image.');
      } else {
        handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
      }
    } finally {
      setBusyProdId(null);
    }
  };

  const handleRemoveProductFromCatalog = async (product: Product) => {
    if (!isFullAdmin) {
      onNotify('Only Full Administrators can permanently remove products.');
      return;
    }
    setBusyProdId(product.id);
    try {
      await deleteDoc(doc(db, 'products', product.id));
      setConfirmRemoveProdId(null);
      onNotify(`Removed "${product.name}" from ${product.category || 'Saree'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `products/${product.id}`);
    } finally {
      setBusyProdId(null);
    }
  };

  const handleSaveLiveSale = async (active: boolean) => {
    if (!isFullAdmin) {
      onNotify('Only Full Administrators can launch or end live sales.');
      return;
    }
    const cleanTitle = saleTitle.trim().slice(0, 100);
    const cleanDiscount = discountLabel.trim().slice(0, 60);
    if (active && cleanTitle.length < 2) {
      onNotify('Enter a live sale title (minimum 2 characters).');
      return;
    }
    if (active && cleanDiscount.length < 2) {
      onNotify('Enter a discount headline (e.g. FLAT ₹500 OFF).');
      return;
    }

    let endsAtIso = '';
    if (endsAtLocal) {
      const dt = new Date(endsAtLocal);
      if (!Number.isNaN(dt.getTime())) {
        endsAtIso = dt.toISOString();
      }
    }

    const nextSale: LiveSaleConfig = {
      active,
      title: cleanTitle.length >= 2 ? cleanTitle : 'Festive Live Sale',
      discountLabel: cleanDiscount.length >= 2 ? cleanDiscount : 'SPECIAL OFFER',
      couponCode: couponCode.trim().slice(0, 40),
      targetCatalog: (targetCatalog || 'All').trim().slice(0, 50),
      endsAtIso,
      bannerNote: bannerNote.trim().slice(0, 160),
    };

    setSavingSale(true);
    try {
      const payload = buildBaseSettingsPayload();
      payload.liveSale = nextSale;
      await setDoc(doc(db, 'storeSettings', 'main'), payload);
      if (active) {
        await setDoc(doc(db, 'notifications', `notif_sale_${Date.now()}`), {
          type: 'LIVE_SALE',
          title: `LIVE SALE: ${nextSale.title}`,
          message: `${nextSale.discountLabel}${nextSale.couponCode ? ` · Use code ${nextSale.couponCode}` : ''}`,
          category: nextSale.targetCatalog || 'All',
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
      onNotify(
        active
          ? `LIVE SALE activated: "${nextSale.title}" is now visible to all customers.`
          : 'Live sale ended. Storefront returned to default festive banner.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'storeSettings/main');
    } finally {
      setSavingSale(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* 1. Multiple Catalogs Add & Remove Dropdown Manager */}
        <section className="bg-white border border-[#E5E0D8] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8B1E24]">
                <Layers className="w-3.5 h-3.5" />
                Present Catalog Menu
              </div>
              <h3 className="font-display text-xl font-semibold text-[#1C1917] mt-0.5">
                Add &amp; Remove Catalogs
              </h3>
              <p className="text-xs text-[#57534E]">
                Updates dropdowns in Admin forms and Customer mobile tabs immediately.
              </p>
            </div>
            <span className="shrink-0 font-mono text-[11px] px-2.5 py-1 bg-[#FAF8F5] border border-[#E5E0D8] text-[#1C1917] tabular-nums">
              {activeCatalogs.length} / 30
            </span>
          </div>

          {/* Add from Suggested Dropdown */}
          <div className="p-3.5 bg-[#FAF8F5] border border-[#E5E0D8] space-y-3">
            <label className="block text-[11px] font-semibold text-[#1C1917]">
              Quick-Add Catalog Dropdown
            </label>
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <select
                aria-label="Choose catalog to add"
                value={quickAddSelect}
                disabled={suggestedToAdd.length === 0 || !isFullAdmin || savingCatalogs}
                onChange={(e) => setQuickAddSelect(e.target.value)}
                className="flex-1 min-w-[160px] px-3 py-2 bg-white border border-[#E5E0D8] text-xs font-medium text-[#1C1917] focus:outline-none focus:border-[#8B1E24]"
              >
                {suggestedToAdd.length === 0 ? (
                  <option value="">All suggested catalogs already added</option>
                ) : (
                  suggestedToAdd.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                disabled={!quickAddSelect || !isFullAdmin || savingCatalogs}
                onClick={() => void handleAddCatalog(quickAddSelect)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E171C] disabled:opacity-50 whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5" />
                Add Selected
              </button>
            </div>

            {suggestedToAdd.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {suggestedToAdd.slice(0, 6).map((cat) => (
                  <button
                    key={`chip_${cat}`}
                    type="button"
                    disabled={!isFullAdmin || savingCatalogs}
                    onClick={() => void handleAddCatalog(cat)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#E5E0D8] text-[11px] font-medium text-[#57534E] hover:border-[#8B1E24] hover:text-[#8B1E24] disabled:opacity-50"
                  >
                    <span>+</span>
                    {cat}
                  </button>
                ))}
              </div>
            )}

            {/* Custom Catalog Name */}
            <div className="pt-2 border-t border-[#E5E0D8] flex flex-wrap sm:flex-nowrap gap-2">
              <input
                type="text"
                value={customCatalogInput}
                disabled={!isFullAdmin || savingCatalogs}
                onChange={(e) => setCustomCatalogInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleAddCatalog(customCatalogInput);
                  }
                }}
                placeholder="Or type custom catalog (e.g. Kurti Set, Dupatta, Sharara)"
                maxLength={40}
                className="flex-1 min-w-[180px] px-3 py-2 bg-white border border-[#E5E0D8] text-xs focus:outline-none focus:border-[#8B1E24]"
              />
              <button
                type="button"
                disabled={!customCatalogInput.trim() || !isFullAdmin || savingCatalogs}
                onClick={() => void handleAddCatalog(customCatalogInput)}
                className="px-4 py-2 border border-[#1C1917] bg-[#1C1917] text-white text-xs font-medium hover:bg-[#8B1E24] hover:border-[#8B1E24] disabled:opacity-50 whitespace-nowrap"
              >
                Add Custom
              </button>
            </div>
          </div>

          {/* Remove Catalog via Dropdown */}
          <div className="p-3.5 bg-[#FFF9F9] border border-[#FECACA] space-y-2.5">
            <label className="block text-[11px] font-semibold text-[#991B1B]">
              Remove Catalog Dropdown
            </label>
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <select
                aria-label="Choose catalog to remove"
                value={removeSelect}
                disabled={activeCatalogs.length <= 1 || !isFullAdmin || savingCatalogs}
                onChange={(e) => {
                  setRemoveSelect(e.target.value);
                  setPendingConfirmRemove(null);
                }}
                className="flex-1 min-w-[160px] px-3 py-2 bg-white border border-[#E5E0D8] text-xs font-medium text-[#1C1917] focus:outline-none focus:border-[#991B1B]"
              >
                {activeCatalogs.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat} ({productCounts[cat] || 0} pcs)
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!removeSelect || activeCatalogs.length <= 1 || !isFullAdmin || savingCatalogs}
                onClick={() => requestRemoveCatalog(removeSelect)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#991B1B] text-white text-xs font-medium hover:bg-[#7F1D1D] disabled:opacity-50 whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove Selected
              </button>
            </div>

            {pendingConfirmRemove && (
              <div className="p-2.5 bg-white border border-[#FCA5A5] flex flex-wrap items-center justify-between gap-2 text-xs">
                <p className="text-[#7F1D1D]">
                  <strong>{pendingConfirmRemove}</strong> currently has{' '}
                  {productCounts[pendingConfirmRemove] || 0} product(s). Removing hides it from
                  dropdown menus (products stay saved).
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={savingCatalogs}
                    onClick={() => requestRemoveCatalog(pendingConfirmRemove)}
                    className="px-2.5 py-1 bg-[#991B1B] text-white text-[11px] font-semibold"
                  >
                    Confirm Remove
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingConfirmRemove(null)}
                    className="px-2.5 py-1 border border-[#E5E0D8] text-[11px] text-[#57534E]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* 2. Live Sales Creation & Storefront Broadcast */}
        <section className="bg-white border border-[#E5E0D8] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#7E22CE]">
                <Radio className="w-3.5 h-3.5" />
                Live Sale Studio
              </div>
              <h3 className="font-display text-xl font-semibold text-[#1C1917] mt-0.5">
                Create &amp; Launch Live Sale
              </h3>
              <p className="text-xs text-[#57534E]">
                Broadcast a real-time flash sale banner &amp; alert on every customer&apos;s screen.
              </p>
            </div>
            <span
              className={`shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 text-[10px] font-bold tracking-wider uppercase border ${
                isLiveNow
                  ? 'bg-[#FEF2F2] border-[#FCA5A5] text-[#991B1B]'
                  : 'bg-[#FAF8F5] border-[#E5E0D8] text-[#78716C]'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isLiveNow ? 'bg-[#DC2626] animate-pulse' : 'bg-[#A8A29E]'
                }`}
              />
              {isLiveNow ? 'LIVE NOW' : 'OFFLINE'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                Live Sale Title
              </label>
              <input
                type="text"
                value={saleTitle}
                disabled={!isFullAdmin || savingSale}
                onChange={(e) => setSaleTitle(e.target.value)}
                maxLength={100}
                placeholder="e.g. Festive Kurti & Plazo Live Sale"
                className="w-full px-3 py-2 border border-[#E5E0D8] text-xs focus:outline-none focus:border-[#7E22CE]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                Discount Headline
              </label>
              <input
                type="text"
                value={discountLabel}
                disabled={!isFullAdmin || savingSale}
                onChange={(e) => setDiscountLabel(e.target.value)}
                maxLength={60}
                placeholder="e.g. FLAT ₹500 OFF"
                className="w-full px-3 py-2 border border-[#E5E0D8] text-xs focus:outline-none focus:border-[#7E22CE]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                Target Catalog
              </label>
              <select
                value={targetCatalog}
                disabled={!isFullAdmin || savingSale}
                onChange={(e) => setTargetCatalog(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-[#E5E0D8] text-xs font-medium text-[#1C1917] focus:outline-none focus:border-[#7E22CE]"
              >
                <option value="All">All Catalogs</option>
                {activeCatalogs.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat} ({productCounts[cat] || 0} pcs)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                Attach Coupon Code
              </label>
              <select
                value={couponCode}
                disabled={!isFullAdmin || savingSale}
                onChange={(e) => setCouponCode(e.target.value)}
                className="w-full px-3 py-2 bg-white border border-[#E5E0D8] text-xs font-medium text-[#1C1917] focus:outline-none focus:border-[#7E22CE]"
              >
                <option value="">No Coupon Attached</option>
                <option value="SARIKA200">SARIKA200 (₹200 Off ₹1,500+)</option>
                <option value="SARIKA500">SARIKA500 (₹500 Off ₹3,000+)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                Sale Ends At
              </label>
              <input
                type="datetime-local"
                value={endsAtLocal}
                disabled={!isFullAdmin || savingSale}
                onChange={(e) => setEndsAtLocal(e.target.value)}
                className="w-full px-3 py-2 border border-[#E5E0D8] text-xs font-mono focus:outline-none focus:border-[#7E22CE]"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#57534E] mb-1">
                Short Banner Note
              </label>
              <input
                type="text"
                value={bannerNote}
                disabled={!isFullAdmin || savingSale}
                onChange={(e) => setBannerNote(e.target.value)}
                maxLength={160}
                placeholder="e.g. Same-day Satna rider dispatch · Limited pieces"
                className="w-full px-3 py-2 border border-[#E5E0D8] text-xs focus:outline-none focus:border-[#7E22CE]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#78716C] flex items-center gap-1">
              <Sparkles className="w-3 h-3 text-[#7E22CE]" />
              Customer Mobile Banner Preview
            </p>
            <div className="rounded-xl bg-gradient-to-r from-[#6B138F] via-[#9B1C4A] to-[#8B1E24] p-3 text-white shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white text-[#991B1B] text-[9px] font-black tracking-wider">
                      <Flame className="w-2.5 h-2.5" />
                      LIVE SALE
                    </span>
                    <span className="text-[10px] font-semibold text-white/90 truncate">
                      {targetCatalog === 'All' ? 'All Collections' : targetCatalog}
                    </span>
                  </div>
                  <p className="text-sm font-extrabold leading-tight truncate">
                    {saleTitle || 'Festive Live Sale'}
                  </p>
                  <p className="text-[11px] font-bold text-[#FDE68A] truncate">
                    {discountLabel || 'SPECIAL OFFER'}
                    {bannerNote ? ` · ${bannerNote}` : ''}
                  </p>
                </div>
                <div className="shrink-0 flex flex-col items-end gap-1">
                  {couponCode && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white/95 text-[#1C1917] text-[10px] font-black">
                      <Tag className="w-2.5 h-2.5 text-[#8B1E24]" />
                      {couponCode}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-white">
                    Shop Now <ChevronRight className="w-3 h-3" />
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              disabled={!isFullAdmin || savingSale}
              onClick={() => void handleSaveLiveSale(true)}
              className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-gradient-to-r from-[#7E22CE] to-[#8B1E24] text-white text-xs font-semibold hover:opacity-95 disabled:opacity-50"
            >
              <Radio className="w-3.5 h-3.5" />
              {savingSale
                ? 'Saving...'
                : isLiveNow
                  ? 'Update Live Sale'
                  : 'Go Live Now'}
            </button>
            {isLiveNow && (
              <button
                type="button"
                disabled={!isFullAdmin || savingSale}
                onClick={() => void handleSaveLiveSale(false)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 border border-[#991B1B] bg-white text-[#991B1B] text-xs font-semibold hover:bg-[#FEF2F2] disabled:opacity-50"
              >
                <Power className="w-3.5 h-3.5" />
                End Live Sale
              </button>
            )}
          </div>
        </section>
      </div>

      {/* 3. Category-Wise Picture Change & Product Add / Remove Manager */}
      <section className="bg-white border border-[#E5E0D8] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#8B1E24]">
              <ImagePlus className="w-3.5 h-3.5" />
              Category-Wise Visuals &amp; Products
            </p>
            <h3 className="font-display text-xl font-semibold text-[#1C1917] mt-0.5">
              Change Catalog Cover Picture, Add &amp; Remove Products
            </h3>
            <p className="text-xs text-[#57534E]">
              Every cover photo update reflects immediately in the customer mobile category strip.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-4">
          {activeCatalogs.map((cat) => {
            const catItems = productsByCategory[cat] || [];
            const customImg = catalogImages[cat] || '';
            const previewImg = customImg || catItems[0]?.imageUrl || '';
            const isExpanded = expandedCategory === cat;

            return (
              <div
                key={cat}
                className="border border-[#E5E0D8] bg-[#FAF8F5] flex flex-col"
              >
                <div className="p-3.5 flex items-start gap-3">
                  {/* Cover Thumbnail */}
                  <div className="w-16 h-16 shrink-0 border border-[#E5E0D8] bg-white overflow-hidden flex items-center justify-center">
                    {previewImg ? (
                      <img
                        src={previewImg}
                        alt={cat}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <ImagePlus className="w-5 h-5 text-[#A8A29E]" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1C1917] truncate">{cat}</p>
                        <p className="text-[11px] font-mono text-[#78716C] tabular-nums">
                          {catItems.length} product{catItems.length === 1 ? '' : 's'}
                          {customImg ? ' · Custom Cover' : ' · Auto Cover'}
                        </p>
                      </div>
                      {isFullAdmin && activeCatalogs.length > 1 && (
                        <button
                          type="button"
                          onClick={() => requestRemoveCatalog(cat)}
                          aria-label={`Remove ${cat} catalog`}
                          className="p-1 text-[#78716C] hover:text-[#991B1B]"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Photo Action Controls */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <label
                        className={`inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold border cursor-pointer ${
                          isFullAdmin
                            ? 'bg-white border-[#8B1E24] text-[#8B1E24] hover:bg-[#8B1E24] hover:text-white'
                            : 'bg-[#F5F5F4] border-[#E5E0D8] text-[#A8A29E] pointer-events-none'
                        }`}
                      >
                        <ImagePlus className="w-3 h-3" />
                        Change Photo
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          className="sr-only"
                          disabled={!isFullAdmin || savingCatalogs}
                          onChange={(e) => {
                            const file = e.target.files?.[0] || null;
                            void handleUploadCatalogPhoto(cat, file);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      {customImg && isFullAdmin && (
                        <button
                          type="button"
                          disabled={savingCatalogs}
                          onClick={() => void handleResetCatalogPhoto(cat)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium bg-white border border-[#E5E0D8] text-[#57534E] hover:text-[#1C1917]"
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Optional Image URL paste bar */}
                {isFullAdmin && (
                  <div className="px-3.5 pb-2.5 flex gap-1.5">
                    <input
                      type="url"
                      value={urlDraftByCat[cat] || ''}
                      onChange={(e) =>
                        setUrlDraftByCat((prev) => ({ ...prev, [cat]: e.target.value }))
                      }
                      placeholder="Or paste cover photo URL (https://...)"
                      className="flex-1 min-w-0 px-2 py-1 bg-white border border-[#E5E0D8] text-[10px] focus:outline-none focus:border-[#8B1E24]"
                    />
                    <button
                      type="button"
                      disabled={!(urlDraftByCat[cat] || '').trim() || savingCatalogs}
                      onClick={() => void handleSaveCatalogPhotoUrl(cat)}
                      className="px-2 py-1 bg-[#1C1917] text-white text-[10px] font-semibold disabled:opacity-40"
                    >
                      Save
                    </button>
                  </div>
                )}

                {/* Product Actions Row */}
                <div className="px-3.5 py-2.5 bg-white border-t border-[#E5E0D8] flex flex-wrap items-center justify-between gap-2">
                  {onQuickAddProductToCategory && (
                    <button
                      type="button"
                      onClick={() => onQuickAddProductToCategory(cat)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#8B1E24] text-white text-[11px] font-semibold hover:bg-[#6E171C]"
                    >
                      <Plus className="w-3 h-3" />
                      Add Product
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setExpandedCategory(isExpanded ? null : cat)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#E5E0D8] text-[11px] font-semibold text-[#1C1917] hover:border-[#8B1E24]"
                  >
                    {isExpanded ? 'Hide Products' : `Manage Products (${catItems.length})`}
                    {isExpanded ? (
                      <ChevronUp className="w-3 h-3" />
                    ) : (
                      <ChevronDown className="w-3 h-3" />
                    )}
                  </button>
                </div>

                {/* Expanded Category-Wise Product List */}
                {isExpanded && (
                  <div className="border-t border-[#E5E0D8] bg-[#FDFCFB] divide-y divide-[#E5E0D8] max-h-72 overflow-y-auto">
                    {catItems.length === 0 ? (
                      <p className="p-3 text-[11px] text-[#78716C] text-center">
                        No products in <strong>{cat}</strong> yet. Click &ldquo;Add Product&rdquo; above.
                      </p>
                    ) : (
                      catItems.map((prod) => (
                        <div key={prod.id} className="p-2.5 flex items-center gap-2.5">
                          <div className="w-11 h-11 shrink-0 border border-[#E5E0D8] bg-white overflow-hidden">
                            {prod.imageUrl ? (
                              <img
                                src={prod.imageUrl}
                                alt={prod.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full bg-[#F5F5F4]" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-[11px] font-semibold text-[#1C1917] truncate">
                              {prod.name}
                            </p>
                            <p className="text-[10px] font-mono text-[#78716C] tabular-nums">
                              ₹{prod.priceInr.toLocaleString('en-IN')} · Stock {prod.stock}
                            </p>
                          </div>
                          <div className="shrink-0 flex items-center gap-1">
                            <label
                              title="Change product picture"
                              className="p-1.5 border border-[#E5E0D8] bg-white text-[#57534E] hover:border-[#8B1E24] hover:text-[#8B1E24] cursor-pointer"
                            >
                              <ImagePlus className="w-3 h-3" />
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="sr-only"
                                disabled={busyProdId === prod.id}
                                onChange={(e) => {
                                  const file = e.target.files?.[0] || null;
                                  void handleUploadProductPhoto(prod, file);
                                  e.target.value = '';
                                }}
                              />
                            </label>
                            {onEditProduct && (
                              <button
                                type="button"
                                title="Edit product"
                                onClick={() => onEditProduct(prod)}
                                className="p-1.5 border border-[#E5E0D8] bg-white text-[#57534E] hover:border-[#8B1E24] hover:text-[#8B1E24]"
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                            {isFullAdmin &&
                              (confirmRemoveProdId === prod.id ? (
                                <button
                                  type="button"
                                  disabled={busyProdId === prod.id}
                                  onClick={() => void handleRemoveProductFromCatalog(prod)}
                                  className="px-2 py-1 bg-[#991B1B] text-white text-[10px] font-bold"
                                >
                                  Delete
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  title="Remove product"
                                  onClick={() => setConfirmRemoveProdId(prod.id)}
                                  className="p-1.5 border border-[#FECACA] bg-[#FFF9F9] text-[#991B1B] hover:bg-[#991B1B] hover:text-white"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              ))}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
