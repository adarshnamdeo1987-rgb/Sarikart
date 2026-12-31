import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  CheckCircle2,
  Copy,
  CreditCard,
  Crown,
  FileDown,
  Film,
  ImagePlus,
  Layers,
  Mail,
  MessageCircle,
  Package,
  Pencil,
  Plus,
  Printer,
  Radio,
  Receipt,
  ScanLine,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShoppingBag,
  Smartphone,
  Star,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { ADMIN_BOOTSTRAP_EMAIL, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  CATEGORY_PRESET_DEFAULTS,
  INITIAL_SEED_PRODUCTS,
  STORE_CATALOG_CATEGORIES,
} from '../data/storeDefaults';
import type {
  Campaign,
  CustomerFeedback,
  ErpPermission,
  Order,
  OrderPrivateContact,
  OrderStatus,
  PaymentStatus,
  PincodeDeliveryRule,
  Product,
  StorePage,
  StoreSettings,
  UserProfile,
} from '../types';
import { AdminRightsPanel } from './AdminRightsPanel';
import { BarcodePrintModal } from './BarcodePrintModal';
import { BarcodeScannerModal, SvgBarcode } from './BarcodeWidget';
import { CatalogAndLiveSalePanel } from './CatalogAndLiveSalePanel';
import { CourierDispatchPanel } from './CourierDispatchPanel';
import { CustomerFeedbackView } from './CustomerFeedbackView';
import { ErpBillingDialogModal, type BillingDialogTab } from './ErpBillingDialogModal';
import { ErpExecutiveDashboard } from './ErpExecutiveDashboard';
import { ErpPosBillingPanel } from './ErpPosBillingPanel';
import { GoogleSearchAndMapsCard } from './GoogleSearchAndMapsCard';
import { InvoiceModal } from './InvoiceModal';
import { LiveAppLinksPanel } from './LiveAppLinksPanel';
import { NotificationsAndWhatsappPanel } from './NotificationsAndWhatsappPanel';
import { ProSuitePanel } from './ProSuitePanel';
import { SalesReportsPanel } from './SalesReportsPanel';
import { downloadPdfBlob, generateInvoicePdf } from '../utils/pdfInvoice';
import {
  computeOrderTotalsWithGst,
  formatPaymentMethodLabel,
  isValidIndianMobile,
  readDefaultGstEnabled,
  saveDefaultGstEnabled,
  sendInvoicePdfOnWhatsApp,
  type WhatsAppPdfSendResult,
} from '../utils/whatsappInvoice';

interface AdminDashboardViewProps {
  user: User | null;
  profile: UserProfile | null;
  products: Product[];
  orders: Order[];
  campaigns: Campaign[];
  feedbackList: CustomerFeedback[];
  storeSettings: StoreSettings;
  storePages?: StorePage[];
  staffCount?: number;
  pincodeRules?: PincodeDeliveryRule[];
  onSignIn: () => Promise<void>;
  onAddToBillingBag?: (product: Product) => void;
  onSwitchToCustomerApp?: () => void;
  onOpenCustomerDownloadModal?: () => void;
  initialTab?: AdminTab;
}

export type AdminTab =
  | 'analytics'
  | 'billing'
  | 'inventory'
  | 'catalogs'
  | 'orders'
  | 'courier'
  | 'notifications'
  | 'feedback'
  | 'rights'
  | 'campaigns'
  | 'prosuite'
  | 'branding';

interface BatchProductRow {
  localId: string;
  sku: string;
  barcode: string;
  name: string;
  category: string;
  weave: string;
  origin: string;
  fabric: string;
  colors: string[];
  sizes: string[];
  priceInr: string;
  mrpInr: string;
  stock: string;
  galleryImages: string[];
  videoUrl: string;
  description: string;
}

const STUDIO_PRESET_IMAGES = [
  { label: 'Banarasi Crimson Silk', url: '/src/assets/images/hero_sarika_banarasi_1797135198608.jpg' },
  { label: 'Kanjeevaram Emerald', url: '/src/assets/images/saree_kanjeevaram_emerald_1797135197759.jpg' },
  { label: 'Chanderi Ivory Tissue', url: '/src/assets/images/saree_chanderi_ivory_1797135198497.jpg' },
  { label: 'Tussar Saffron Ochre', url: '/src/assets/images/saree_tussar_terracotta_1797135198819.jpg' },
  { label: 'Maheshwari Indigo', url: '/src/assets/images/saree_maheshwari_indigo_1797135199407.jpg' },
  { label: 'Handloom Pit Weaver', url: '/src/assets/images/sarika_weaver_craft_1797135199711.jpg' },
];

const QUICK_COLORS = [
  'Sindoor Crimson',
  'Bridal Crimson',
  'Deep Emerald',
  'Warm Ivory',
  'Midnight Indigo',
  'Saffron Terracotta',
  'Rani Pink',
  'Rose Pink',
  'Antique Gold',
  'Deep Maroon',
  'Haldi Yellow',
  'Royal Blue',
];

function createEmptyBatchRow(index: number, category = 'Saree'): BatchProductRow {
  const preset = CATEGORY_PRESET_DEFAULTS[category] || CATEGORY_PRESET_DEFAULTS.Saree;
  const defaultPrice =
    category === 'Bridal Lehenga'
      ? '38500'
      : category === 'Bridal Saree'
        ? '24500'
        : category === 'Salwar Suit'
          ? '6500'
          : category === 'Plazo'
            ? '2200'
            : category === 'Kurti'
              ? '1800'
              : category === 'Kids Wear'
                ? '3200'
                : '12500';
  const defaultMrp = String(Math.round(Number(defaultPrice) * 1.18));

  return {
    localId: `row_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 5)}`,
    sku: '',
    barcode: '',
    name: '',
    category,
    weave: preset.defaultWeave,
    origin: 'Satna, M.P.',
    fabric: preset.defaultFabric,
    colors: [...preset.defaultColors],
    sizes: [...preset.defaultSizes],
    priceInr: defaultPrice,
    mrpInr: defaultMrp,
    stock: '6',
    galleryImages: [STUDIO_PRESET_IMAGES[index % STUDIO_PRESET_IMAGES.length].url],
    videoUrl: '',
    description: `Curated ${category.toLowerCase()} piece crafted for SARI-KA Satna.`,
  };
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({
  user,
  profile,
  products,
  orders,
  campaigns,
  feedbackList,
  storeSettings,
  storePages = [],
  staffCount = 1,
  pincodeRules = [],
  onSignIn,
  onAddToBillingBag,
  onSwitchToCustomerApp,
  onOpenCustomerDownloadModal,
  initialTab,
}) => {
  const isFullAdmin =
    Boolean(user?.emailVerified) &&
    (profile?.role === 'admin' || user?.email === ADMIN_BOOTSTRAP_EMAIL);
  const isStaff = Boolean(user?.emailVerified) && profile?.role === 'staff';
  const isAdmin = isFullAdmin || isStaff;

  const allowedPerms: ErpPermission[] = useMemo(() => {
    if (isFullAdmin) {
      return [
        'analytics',
        'billing',
        'inventory',
        'products',
        'orders',
        'courier',
        'feedback',
        'campaigns',
        'rights',
        'branding',
      ];
    }
    if (isStaff) {
      return profile?.permissions?.length
        ? profile.permissions
        : ['analytics', 'billing', 'inventory', 'orders', 'courier', 'feedback'];
    }
    return [];
  }, [isFullAdmin, isStaff, profile?.permissions]);

  const [activeTab, setActiveTab] = useState<AdminTab>(initialTab || 'analytics');
  const [billingDialogOpen, setBillingDialogOpen] = useState(false);
  const [billingDialogTab, setBillingDialogTab] = useState<BillingDialogTab>('pos');
  const openBillingDialog = (tab: BillingDialogTab = 'pos') => {
    setBillingDialogTab(tab);
    setBillingDialogOpen(true);
  };
  const [annualTargetInr, setAnnualTargetInr] = useState<number>(() => {
    if (typeof window !== 'undefined') {
      const raw = Number(window.localStorage.getItem('sarika_annual_target_inr'));
      if (Number.isFinite(raw) && raw >= 10000) return raw;
    }
    return 500000;
  });

  const handleAnnualTargetChange = (next: number) => {
    setAnnualTargetInr(next);
    try {
      window.localStorage.setItem('sarika_annual_target_inr', String(next));
    } catch {
      // ignore storage limits
    }
  };
  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab]);
  const [notice, setNotice] = useState<string | null>(null);
  const [showScanner, setShowScanner] = useState(false);
  const [showPosVerifyScanner, setShowPosVerifyScanner] = useState(false);
  const [verifiedScanResult, setVerifiedScanResult] = useState<{
    code: string;
    product: Product | null;
  } | null>(null);
  const [barcodePrintProducts, setBarcodePrintProducts] = useState<Product[] | null>(null);
  const [barcodePrintTitle, setBarcodePrintTitle] = useState('All Product Barcode Stickers');

  // Dynamic managed catalogs from storeSettings
  const availableCatalogs = useMemo<string[]>(() => {
    const list = storeSettings.catalogs?.filter((c) => c && c.trim().length >= 2);
    return list && list.length > 0 ? list : [...STORE_CATALOG_CATEGORIES];
  }, [storeSettings.catalogs]);

  // Inventory Mode & Filter
  const [inventoryMode, setInventoryMode] = useState<'single' | 'batch' | 'catalogs'>('single');
  const [showCatalogStudioInInventory, setShowCatalogStudioInInventory] = useState(true);
  const [inventoryQuery, setInventoryQuery] = useState('');

  // Single Add Product Form (Multi-Catalog + Multi-Color/Size + Multi-Image)
  const [newSku, setNewSku] = useState('');
  const [newBarcode, setNewBarcode] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<string>('Saree');
  const [newWeave, setNewWeave] = useState('Banarasi');
  const [newOrigin, setNewOrigin] = useState('Varanasi, U.P.');
  const [newFabric, setNewFabric] = useState('Pure Handloom Silk');
  const [newColors, setNewColors] = useState<string[]>(['Sindoor Crimson', 'Antique Gold']);
  const [customColorInput, setCustomColorInput] = useState('');
  const [newSizes, setNewSizes] = useState<string[]>([
    '5.5m Saree + 0.8m Blouse',
    '5.5m Saree + 0.9m Blouse',
  ]);
  const [customSizeInput, setCustomSizeInput] = useState('');
  const [newPrice, setNewPrice] = useState('14500');
  const [newMrp, setNewMrp] = useState('16900');
  const [newStock, setNewStock] = useState('6');
  const [newGalleryImages, setNewGalleryImages] = useState<string[]>([STUDIO_PRESET_IMAGES[0].url]);
  const [customImageUrlInput, setCustomImageUrlInput] = useState('');
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newDesc, setNewDesc] = useState(
    'Handcrafted heritage piece curated by SARI-KA Satna.'
  );

  // Multiple Products / Multi-Catalog Batch Add
  const [batchRows, setBatchRows] = useState<BatchProductRow[]>(() => [
    createEmptyBatchRow(0, 'Saree'),
    createEmptyBatchRow(1, 'Salwar Suit'),
    createEmptyBatchRow(2, 'Kids Wear'),
  ]);
  const [batchSubmitting, setBatchSubmitting] = useState(false);

  // Edit Existing Product Modal
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editCustomColor, setEditCustomColor] = useState('');
  const [editCustomSize, setEditCustomSize] = useState('');
  const [editImageUrlInput, setEditImageUrlInput] = useState('');
  const [editForm, setEditForm] = useState({
    sku: '',
    barcode: '',
    name: '',
    category: 'Saree',
    weave: '',
    origin: '',
    fabric: '',
    colors: [] as string[],
    sizes: [] as string[],
    priceInr: '0',
    mrpInr: '0',
    stock: '0',
    galleryImages: [] as string[],
    videoUrl: '',
    description: '',
    active: true,
  });

  // Branding / Store Settings Form
  const [storeName, setStoreName] = useState(storeSettings.storeName);
  const [tagline, setTagline] = useState(storeSettings.tagline);
  const [address, setAddress] = useState(storeSettings.address);
  const [phone, setPhone] = useState(storeSettings.phone);
  const [upiId, setUpiId] = useState(storeSettings.upiId);
  const [logoUrl, setLogoUrl] = useState(storeSettings.logoUrl);
  const [returnPolicy, setReturnPolicy] = useState(storeSettings.returnPolicy);
  const [instagramHandle, setInstagramHandle] = useState(storeSettings.instagramHandle);
  const [whatsappNumber, setWhatsappNumber] = useState(storeSettings.whatsappNumber);
  const [defaultGstEnabled, setDefaultGstEnabled] = useState<boolean>(readDefaultGstEnabled);

  // Campaign Form
  const [campName, setCampName] = useState('');
  const [campSubject, setCampSubject] = useState('');
  const [campType, setCampType] = useState<Campaign['templateType']>('FESTIVE_LAUNCH');
  const [campBody, setCampBody] = useState('');
  const [campSchedule, setCampSchedule] = useState('2026-12-25T10:00');

  // Invoice Modal & Order Contacts Cache
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);
  const [invoiceContact, setInvoiceContact] = useState<OrderPrivateContact | null>(null);
  const [orderContacts, setOrderContacts] = useState<Record<string, OrderPrivateContact>>({});
  const [sendingPdfOrderId, setSendingPdfOrderId] = useState<string | null>(null);
  const [lastWaPdfResult, setLastWaPdfResult] = useState<WhatsAppPdfSendResult | null>(null);

  useEffect(() => {
    if (!isAdmin || activeTab !== 'orders' || orders.length === 0) return;
    let cancelled = false;

    async function hydrateContacts() {
      const pending = orders.filter((o) => !orderContacts[o.id]).slice(0, 25);
      if (pending.length === 0) return;
      const updates: Record<string, OrderPrivateContact> = {};
      await Promise.all(
        pending.map(async (ord) => {
          try {
            const snap = await getDoc(doc(db, 'orders', ord.id, 'private', 'contact'));
            if (snap.exists()) {
              updates[ord.id] = snap.data() as OrderPrivateContact;
            }
          } catch {
            // ignore missing/restricted
          }
        })
      );
      if (!cancelled && Object.keys(updates).length > 0) {
        setOrderContacts((prev) => ({ ...prev, ...updates }));
      }
    }

    void hydrateContacts();
    return () => {
      cancelled = true;
    };
  }, [activeTab, isAdmin, orders, orderContacts]);

  const metrics = useMemo(() => {
    const paidList = orders.filter((o) => o.paymentStatus === 'PAID');
    const pendingList = orders.filter((o) => o.paymentStatus === 'PENDING');
    const totalRevenue = paidList.reduce((sum, o) => sum + o.totalInr, 0);
    const pendingAmount = pendingList.reduce((sum, o) => sum + o.totalInr, 0);
    const paidOrders = paidList.length;
    const pendingCount = pendingList.length;
    const lowStock = products.filter((p) => p.stock <= 5).length;
    const avgOrder = paidOrders ? Math.round(totalRevenue / paidOrders) : 0;

    const weaveRevenue: Record<string, number> = {};
    products.forEach((p) => {
      weaveRevenue[p.weave] = (weaveRevenue[p.weave] || 0) + p.priceInr * Math.max(1, 10 - p.stock);
    });
    const maxWeaveVal = Math.max(1, ...Object.values(weaveRevenue));

    return {
      totalRevenue,
      pendingAmount,
      paidOrders,
      pendingCount,
      lowStock,
      avgOrder,
      weaveRevenue,
      maxWeaveVal,
    };
  }, [orders, products]);

  const filteredInventory = useMemo(() => {
    const q = inventoryQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        (p.category || 'Saree').toLowerCase().includes(q) ||
        p.weave.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        (p.color || '').toLowerCase().includes(q) ||
        (p.colors || []).some((c) => c.toLowerCase().includes(q)) ||
        (p.size || '').toLowerCase().includes(q) ||
        (p.sizes || []).some((s) => s.toLowerCase().includes(q))
    );
  }, [products, inventoryQuery]);

  if (!user) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-[#E5E0D8] p-10">
          <ShieldAlert className="w-8 h-8 text-[#8B1E24] mx-auto mb-3" />
          <p className="text-xs font-medium text-[#8B1E24]">
            SARI-KA Desktop ERP Suite · Satna (M.P.)
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#1C1917] mt-1">
            Staff &amp; Admin Portal
          </h1>
          <p className="text-sm text-[#57534E] mt-2">
            Sign in with your authorized Google account, email &amp; password, or scan your admin-issued QR badge to unlock POS billing, inventory, barcodes, and courier dispatch.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void onSignIn()}
              className="px-6 py-3 bg-[#8B1E24] text-white text-sm font-medium hover:bg-[#6E161B]"
            >
              Sign In (Google / Email / QR)
            </button>
            {onSwitchToCustomerApp && (
              <button
                type="button"
                onClick={onSwitchToCustomerApp}
                className="px-6 py-3 border border-[#E5E0D8] bg-[#FAF8F5] text-sm font-medium text-[#1C1917] hover:border-[#1C1917]"
              >
                Open Customer Store
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (!isAdmin) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center">
        <div className="bg-white border border-[#E5E0D8] p-10">
          <ShieldAlert className="w-8 h-8 text-[#B91C1C] mx-auto mb-3" />
          <h1 className="font-display text-3xl font-semibold text-[#1C1917]">
            Customer Account Active
          </h1>
          <p className="text-sm text-[#57534E] mt-2">
            This area is reserved for authorized boutique staff. Continue to the SARI-KA store to browse sarees and track orders.
          </p>
          {onSwitchToCustomerApp && (
            <button
              type="button"
              onClick={onSwitchToCustomerApp}
              className="mt-6 px-6 py-3 bg-[#8B1E24] text-white text-sm font-medium hover:bg-[#6E161B]"
            >
              Go to Customer Store
            </button>
          )}
        </div>
      </div>
    );
  }

  const showToast = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 3500);
  };

  const readMediaFile = (
    file: File,
    maxBytes: number,
    label: string,
    onDone: (dataUrl: string) => void
  ) => {
    if (file.size > maxBytes) {
      const limitLabel =
        maxBytes >= 1024 * 1024
          ? `${(maxBytes / (1024 * 1024)).toFixed(maxBytes % (1024 * 1024) === 0 ? 0 : 1)} MB`
          : `${maxBytes % 1024 === 0 ? maxBytes / 1024 : Math.round(maxBytes / 1000)} KB`;
      showToast(`Please select a ${label} under ${limitLabel}.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onDone(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const optimizeLogoDataUrl = (rawDataUrl: string): Promise<string | null> => {
    if (rawDataUrl.length <= 500_000) {
      return Promise.resolve(rawDataUrl);
    }

    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || 512;
          const h = img.naturalHeight || 512;
          const candidates = [640, 480, 360];

          for (const maxDim of candidates) {
            const scale = Math.min(1, maxDim / Math.max(w, h));
            const targetW = Math.max(1, Math.round(w * scale));
            const targetH = Math.max(1, Math.round(h * scale));
            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (!ctx) continue;

            ctx.clearRect(0, 0, targetW, targetH);
            ctx.drawImage(img, 0, 0, targetW, targetH);

            const pngUrl = canvas.toDataURL('image/png');
            if (pngUrl.length <= 700_000) {
              resolve(pngUrl);
              return;
            }

            const webpHigh = canvas.toDataURL('image/webp', 0.9);
            if (webpHigh.length <= 700_000) {
              resolve(webpHigh);
              return;
            }

            const webpMid = canvas.toDataURL('image/webp', 0.75);
            if (webpMid.length <= 700_000) {
              resolve(webpMid);
              return;
            }

            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.drawImage(img, 0, 0, targetW, targetH);
            const jpegUrl = canvas.toDataURL('image/jpeg', 0.85);
            if (jpegUrl.length <= 700_000) {
              resolve(jpegUrl);
              return;
            }
          }
          resolve(null);
          resolve(null);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = rawDataUrl;
    });
  };

  const optimizeProductImageDataUrl = (rawDataUrl: string): Promise<string | null> => {
    if (rawDataUrl.length <= 120_000) {
      return Promise.resolve(rawDataUrl);
    }
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || 720;
          const h = img.naturalHeight || 720;
          const maxDims = [760, 600, 460];
          for (const maxDim of maxDims) {
            const scale = Math.min(1, maxDim / Math.max(w, h));
            const targetW = Math.max(1, Math.round(w * scale));
            const targetH = Math.max(1, Math.round(h * scale));
            const canvas = document.createElement('canvas');
            canvas.width = targetW;
            canvas.height = targetH;
            const ctx = canvas.getContext('2d');
            if (!ctx) continue;

            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, targetW, targetH);
            ctx.drawImage(img, 0, 0, targetW, targetH);

            for (const q of [0.84, 0.72, 0.6]) {
              const webpUrl = canvas.toDataURL('image/webp', q);
              if (webpUrl.length <= 125_000) {
                resolve(webpUrl);
                return;
              }
              const jpegUrl = canvas.toDataURL('image/jpeg', q);
              if (jpegUrl.length <= 125_000) {
                resolve(jpegUrl);
                return;
              }
            }
          }
          resolve(null);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = rawDataUrl;
    });
  };

  const processMultipleProductFiles = async (
    files: FileList,
    existingUrls: string[],
    onDone: (mergedUrls: string[]) => void
  ) => {
    const fileArr = Array.from(files).slice(0, Math.max(0, 6 - existingUrls.length));
    if (fileArr.length === 0) {
      showToast('Maximum 6 catalogue images allowed per product.');
      return;
    }

    const added: string[] = [];
    for (const file of fileArr) {
      if (file.size > 5 * 1024 * 1024) {
        showToast(`Skipped ${file.name} (exceeds 5 MB).`);
        continue;
      }
      const rawUrl = await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(file);
      });
      if (!rawUrl) continue;
      const optimized = await optimizeProductImageDataUrl(rawUrl);
      if (optimized) {
        added.push(optimized);
      }
    }

    if (added.length > 0) {
      onDone([...existingUrls, ...added].slice(0, 6));
      showToast(`Added ${added.length} catalogue image(s).`);
    } else {
      showToast('Could not process selected images. Try PNG, JPEG, or WebP files under 5 MB.');
    }
  };

  const handleCategoryChange = (nextCategory: string) => {
    setNewCategory(nextCategory);
    const preset = CATEGORY_PRESET_DEFAULTS[nextCategory];
    if (preset) {
      setNewWeave(preset.defaultWeave);
      setNewFabric(preset.defaultFabric);
      setNewSizes([...preset.defaultSizes]);
      setNewColors([...preset.defaultColors]);
    }
  };

  const handleSeedCatalog = async () => {
    try {
      for (const p of INITIAL_SEED_PRODUCTS) {
        await setDoc(doc(db, 'products', p.id), {
          ...p,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      showToast('Synced all catalogs (Saree, Bridal Saree, Bridal Lehenga, Salwar Suit, Kids Wear).');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'products');
    }
  };

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSku = (newSku.trim() || `SK-${Date.now().toString().slice(-4)}`).replace(/[^a-zA-Z0-9_-]/g, '-');
    const id = `prod_${Date.now()}`;
    const price = Math.max(1, Number(newPrice) || 1000);
    const mrp = Math.max(price, Number(newMrp) || price);
    const stock = Math.max(0, Math.floor(Number(newStock) || 0));
    const cleanColors = newColors.map((c) => c.trim().slice(0, 40)).filter(Boolean).slice(0, 12);
    const cleanSizes = newSizes.map((s) => s.trim().slice(0, 40)).filter(Boolean).slice(0, 12);
    const cleanGallery = newGalleryImages.filter(Boolean).slice(0, 6);
    const coverImage = cleanGallery[0] || STUDIO_PRESET_IMAGES[0].url;

    try {
      await setDoc(doc(db, 'products', id), {
        sku: cleanSku,
        barcode: (newBarcode.trim() || `8904123${Date.now().toString().slice(-6)}`).slice(0, 40),
        name: newName.trim().slice(0, 120),
        category: newCategory.trim().slice(0, 50) || 'Saree',
        weave: newWeave.trim().slice(0, 60),
        origin: newOrigin.trim().slice(0, 80),
        fabric: newFabric.trim().slice(0, 80),
        color: cleanColors[0] || 'Heritage Dye',
        colors: cleanColors.length > 0 ? cleanColors : ['Heritage Dye'],
        size: cleanSizes[0] || 'Free Size',
        sizes: cleanSizes.length > 0 ? cleanSizes : ['Free Size'],
        description: newDesc.trim().slice(0, 1000),
        priceInr: price,
        mrpInr: mrp,
        stock,
        imageUrl: coverImage.slice(0, 250000),
        galleryImages: cleanGallery,
        ...(newVideoUrl.trim() ? { videoUrl: newVideoUrl.trim().slice(0, 300000) } : {}),
        featured: true,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      // Automatically alert customers about the new product arrival
      void setDoc(doc(db, 'notifications', `notif_new_${id}`), {
        type: 'NEW_PRODUCT',
        title: `New Arrival: ${newName.trim().slice(0, 80)}`,
        message: `${newCategory} · ₹${price.toLocaleString('en-IN')} — Now available at ${storeSettings.storeName || 'SARI-KA'}!`,
        productId: id,
        productName: newName.trim().slice(0, 120),
        category: newCategory.trim().slice(0, 50) || 'Saree',
        priceInr: price,
        imageUrl: coverImage.slice(0, 250000),
        createdAt: serverTimestamp(),
      }).catch(() => {});
      setNewName('');
      setNewSku('');
      setNewBarcode('');
      setNewVideoUrl('');
      showToast(`Added ${newName.trim()} (${newCategory}) & pushed alert to customers.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `products/${id}`);
    }
  };

  const updateBatchRow = (localId: string, patch: Partial<BatchProductRow>) => {
    setBatchRows((prev) =>
      prev.map((row) => (row.localId === localId ? { ...row, ...patch } : row))
    );
  };

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validRows = batchRows.filter((r) => r.name.trim().length >= 2);
    if (validRows.length === 0) {
      showToast('Enter at least one product title to batch add.');
      return;
    }

    setBatchSubmitting(true);
    try {
      const batch = writeBatch(db);
      const baseTs = Date.now();
      validRows.forEach((row, idx) => {
        const id = `prod_${baseTs}_${idx}`;
        const cleanSku = (row.sku.trim() || `SK-${(baseTs + idx).toString().slice(-5)}`).replace(
          /[^a-zA-Z0-9_-]/g,
          '-'
        );
        const price = Math.max(1, Number(row.priceInr) || 1000);
        const mrp = Math.max(price, Number(row.mrpInr) || price);
        const stock = Math.max(0, Math.floor(Number(row.stock) || 0));
        const cleanColors = row.colors.map((c) => c.trim().slice(0, 40)).filter(Boolean).slice(0, 12);
        const cleanSizes = row.sizes.map((s) => s.trim().slice(0, 40)).filter(Boolean).slice(0, 12);
        const cleanGallery = row.galleryImages.filter(Boolean).slice(0, 6);
        const cover = cleanGallery[0] || STUDIO_PRESET_IMAGES[idx % STUDIO_PRESET_IMAGES.length].url;

        batch.set(doc(db, 'products', id), {
          sku: cleanSku.slice(0, 40),
          barcode: (row.barcode.trim() || `8904123${(baseTs + idx).toString().slice(-6)}`).slice(0, 40),
          name: row.name.trim().slice(0, 120),
          category: (row.category.trim() || 'Saree').slice(0, 50),
          weave: (row.weave.trim() || 'Handloom').slice(0, 60),
          origin: (row.origin.trim() || 'Satna, M.P.').slice(0, 80),
          fabric: (row.fabric.trim() || 'Pure Silk').slice(0, 80),
          color: cleanColors[0] || 'Heritage Dye',
          colors: cleanColors.length > 0 ? cleanColors : ['Heritage Dye'],
          size: cleanSizes[0] || 'Free Size',
          sizes: cleanSizes.length > 0 ? cleanSizes : ['Free Size'],
          description: (row.description.trim() || 'Curated ethnic wear at SARI-KA Satna.').slice(0, 1000),
          priceInr: price,
          mrpInr: mrp,
          stock,
          imageUrl: cover.slice(0, 250000),
          galleryImages: cleanGallery.length > 0 ? cleanGallery : [cover],
          ...(row.videoUrl.trim() ? { videoUrl: row.videoUrl.trim().slice(0, 300000) } : {}),
          featured: true,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });

      await batch.commit();
      if (validRows[0]) {
        const first = validRows[0];
        void setDoc(doc(db, 'notifications', `notif_batch_${baseTs}`), {
          type: 'NEW_PRODUCT',
          title: `${validRows.length} New Arrivals Added!`,
          message: `Featuring ${first.name.trim().slice(0, 60)}${validRows.length > 1 ? ` & ${validRows.length - 1} more` : ''} across our catalog.`,
          category: first.category.trim().slice(0, 50) || 'Saree',
          priceInr: Math.max(1, Number(first.priceInr) || 1000),
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
      setBatchRows([
        createEmptyBatchRow(0, 'Saree'),
        createEmptyBatchRow(1, 'Salwar Suit'),
        createEmptyBatchRow(2, 'Kids Wear'),
      ]);
      showToast(`Added ${validRows.length} products & notified customers!`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'products/batch');
    } finally {
      setBatchSubmitting(false);
    }
  };

  const openEditProduct = (p: Product) => {
    setEditingProduct(p);
    setEditCustomColor('');
    setEditCustomSize('');
    setEditImageUrlInput('');
    const existingGallery =
      p.galleryImages && p.galleryImages.length > 0
        ? p.galleryImages
        : p.imageUrl
          ? [p.imageUrl]
          : [STUDIO_PRESET_IMAGES[0].url];
    const existingColors =
      p.colors && p.colors.length > 0
        ? p.colors
        : p.color
          ? [p.color]
          : ['Heritage Dye'];
    const existingSizes =
      p.sizes && p.sizes.length > 0
        ? p.sizes
        : p.size
          ? [p.size]
          : ['Free Size'];

    setEditForm({
      sku: p.sku,
      barcode: p.barcode,
      name: p.name,
      category: p.category || 'Saree',
      weave: p.weave,
      origin: p.origin || '',
      fabric: p.fabric || '',
      colors: existingColors,
      sizes: existingSizes,
      priceInr: String(p.priceInr),
      mrpInr: String(p.mrpInr || p.priceInr),
      stock: String(p.stock),
      galleryImages: existingGallery,
      videoUrl: p.videoUrl || '',
      description: p.description || '',
      active: p.active,
    });
  };

  const handleSaveEditProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    const price = Math.max(1, Number(editForm.priceInr) || 1000);
    const mrp = Math.max(price, Number(editForm.mrpInr) || price);
    const stock = Math.max(0, Math.floor(Number(editForm.stock) || 0));
    const cleanColors = editForm.colors.map((c) => c.trim().slice(0, 40)).filter(Boolean).slice(0, 12);
    const cleanSizes = editForm.sizes.map((s) => s.trim().slice(0, 40)).filter(Boolean).slice(0, 12);
    const cleanGallery = editForm.galleryImages.filter(Boolean).slice(0, 6);
    const coverImage = cleanGallery[0] || STUDIO_PRESET_IMAGES[0].url;

    try {
      await updateDoc(doc(db, 'products', editingProduct.id), {
        sku: editForm.sku.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 40) || editingProduct.sku,
        barcode: editForm.barcode.trim().slice(0, 40) || editingProduct.barcode,
        name: editForm.name.trim().slice(0, 120),
        category: editForm.category.trim().slice(0, 50) || 'Saree',
        weave: editForm.weave.trim().slice(0, 60),
        origin: editForm.origin.trim().slice(0, 80),
        fabric: editForm.fabric.trim().slice(0, 80),
        color: cleanColors[0] || 'Heritage Dye',
        colors: cleanColors.length > 0 ? cleanColors : ['Heritage Dye'],
        size: cleanSizes[0] || 'Free Size',
        sizes: cleanSizes.length > 0 ? cleanSizes : ['Free Size'],
        priceInr: price,
        mrpInr: mrp,
        stock,
        imageUrl: coverImage.slice(0, 250000),
        galleryImages: cleanGallery.length > 0 ? cleanGallery : [coverImage],
        videoUrl: editForm.videoUrl.trim().slice(0, 300000),
        description: editForm.description.trim().slice(0, 1000),
        active: editForm.active,
        updatedAt: serverTimestamp(),
      });
      setEditingProduct(null);
      showToast(`Updated ${editForm.name} in inventory.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${editingProduct.id}`);
    }
  };

  const handleAdjustStock = async (product: Product, delta: number) => {
    const nextStock = Math.max(0, Math.floor(product.stock + delta));
    try {
      await updateDoc(doc(db, 'products', product.id), {
        stock: nextStock,
        updatedAt: serverTimestamp(),
      });
      showToast(`Updated ${product.sku} stock to ${nextStock}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
    }
  };

  const handleToggleProductActive = async (product: Product) => {
    try {
      await updateDoc(doc(db, 'products', product.id), {
        active: !product.active,
        updatedAt: serverTimestamp(),
      });
      showToast(`${product.name} marked ${!product.active ? 'Active' : 'Hidden'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
    }
  };

  const handleRemoveProduct = async (product: Product) => {
    try {
      await deleteDoc(doc(db, 'products', product.id));
      showToast(`Removed ${product.name} from catalog.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `products/${product.id}`);
    }
  };

  const handleUpdateOrder = async (
    order: Order,
    nextOrderStatus: OrderStatus,
    nextPaymentStatus: PaymentStatus
  ) => {
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        orderStatus: nextOrderStatus,
        paymentStatus: nextPaymentStatus,
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'publicTracking', order.trackingCode), {
        orderStatus: nextOrderStatus,
        locationLabel:
          nextOrderStatus === 'DELIVERED'
            ? 'Delivered to Customer'
            : nextOrderStatus === 'OUT_FOR_DELIVERY'
              ? 'Rider En Route from Jaystambh Chowk, Satna'
              : 'Processed at SARI-KA Satna Boutique',
        updatedAt: serverTimestamp(),
      });
      showToast(`Order ${order.orderNumber} updated (${nextPaymentStatus} · ${nextOrderStatus}).`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  const handleLogoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const maxLogoBytes = 2 * 1024 * 1024;
    readMediaFile(file, maxLogoBytes, 'logo image', (rawUrl) => {
      void (async () => {
        const optimized = await optimizeLogoDataUrl(rawUrl);
        if (!optimized || optimized.length > 750_000) {
          showToast('Could not optimize this file cleanly. Please try a PNG, JPEG, or WebP under 2 MB.');
          return;
        }
        setLogoUrl(optimized);
        if (optimized.length < rawUrl.length) {
          showToast(
            `Logo ready (optimized from ${Math.round(file.size / 1024)} KB to ${Math.round((optimized.length * 0.75) / 1024)} KB). Click Save Store Branding & Settings.`
          );
        } else {
          showToast('Logo loaded. Click Save Store Branding & Settings to publish.');
        }
      })();
    });
    e.target.value = '';
  };

  const handleSaveBranding = async (e: React.FormEvent, clearLogo = false) => {
    e.preventDefault();
    if (!isFullAdmin) {
      showToast('Only Full Administrators can update store branding or settings.');
      return;
    }
    const nextLogo = clearLogo ? '' : logoUrl;
    if (!clearLogo && nextLogo.length > 750_000) {
      showToast('Logo data is too large. Please re-upload the logo file (up to 2 MB).');
      return;
    }
    if (clearLogo) setLogoUrl('');
    try {
      const brandingPayload: Record<string, unknown> = {
        storeName: storeName.trim().slice(0, 80) || 'SARI-KA',
        tagline: tagline.trim().slice(0, 160),
        address: address.trim().slice(0, 240),
        phone: phone.trim().slice(0, 20),
        upiId: upiId.trim().slice(0, 80),
        logoUrl: nextLogo,
        returnPolicy: returnPolicy.trim().slice(0, 1500),
        instagramHandle: instagramHandle.trim().slice(0, 80),
        whatsappNumber: whatsappNumber.trim().slice(0, 20),
        catalogs: availableCatalogs,
        updatedAt: serverTimestamp(),
      };
      if (storeSettings.catalogImages && Object.keys(storeSettings.catalogImages).length > 0) {
        brandingPayload.catalogImages = storeSettings.catalogImages;
      }
      if (storeSettings.liveSale) {
        brandingPayload.liveSale = storeSettings.liveSale;
      }
      if (storeSettings.whatsappAutomation) {
        brandingPayload.whatsappAutomation = storeSettings.whatsappAutomation;
      }
      if (storeSettings.proSuite) {
        brandingPayload.proSuite = storeSettings.proSuite;
      }
      await setDoc(doc(db, 'storeSettings', 'main'), brandingPayload);
      saveDefaultGstEnabled(defaultGstEnabled);
      showToast(clearLogo ? 'Store logo removed.' : 'Store settings & branding saved.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'storeSettings/main');
    }
  };

  const handleCreateCampaign = async (e: React.FormEvent, dispatchNow: boolean) => {
    e.preventDefault();
    const id = `camp_${Date.now()}`;
    try {
      if (dispatchNow) {
        const token = await user.getIdToken();
        await fetch('/api/campaigns/dispatch', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            name: campName,
            subject: campSubject,
            recipientCount: 142,
          }),
        });
      }
      await setDoc(doc(db, 'campaigns', id), {
        name: campName.trim().slice(0, 120),
        subject: campSubject.trim().slice(0, 160),
        templateType: campType,
        bodyHtml: campBody.trim().slice(0, 5000),
        scheduledAt: campSchedule,
        status: dispatchNow ? 'SENT' : 'SCHEDULED',
        recipientCount: 142,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setCampName('');
      setCampSubject('');
      setCampBody('');
      showToast(dispatchNow ? 'Campaign dispatched!' : 'Campaign scheduled.');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `campaigns/${id}`);
    }
  };

  const fetchOrderContact = async (orderId: string): Promise<OrderPrivateContact | null> => {
    if (orderContacts[orderId]) {
      return orderContacts[orderId];
    }
    try {
      const snap = await getDoc(doc(db, 'orders', orderId, 'private', 'contact'));
      const contact = snap.exists() ? (snap.data() as OrderPrivateContact) : null;
      if (contact) {
        setOrderContacts((prev) => ({ ...prev, [orderId]: contact }));
      }
      return contact;
    } catch {
      return null;
    }
  };

  const openOrderInvoice = async (order: Order) => {
    setInvoiceOrder(order);
    const contact = await fetchOrderContact(order.id);
    setInvoiceContact(contact);
  };

  const handleToggleOrderGst = async (order: Order, enableGst: boolean) => {
    const { gstInr: nextGst, totalInr: nextTotal } = computeOrderTotalsWithGst(order, enableGst);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        gstInr: nextGst,
        totalInr: nextTotal,
        updatedAt: serverTimestamp(),
      });
      setInvoiceOrder((prev) =>
        prev && prev.id === order.id
          ? { ...prev, gstInr: nextGst, totalInr: nextTotal }
          : prev
      );
      showToast(
        enableGst
          ? `Added 5% GST to ${order.invoiceNumber} (New Total: ₹${nextTotal.toLocaleString('en-IN')}).`
          : `Removed GST from ${order.invoiceNumber} (New Total: ₹${nextTotal.toLocaleString('en-IN')}).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    }
  };

  const saveOrderCustomerPhone = async (order: Order, nextPhone: string) => {
    const cleanPhone = nextPhone.trim().slice(0, 24);
    if (cleanPhone.length < 6) return;
    const existing = await fetchOrderContact(order.id);
    const updatedContact: OrderPrivateContact = {
      userId: order.userId,
      phone: cleanPhone,
      ...(existing?.email ? { email: existing.email.slice(0, 160) } : {}),
      shippingAddress:
        existing?.shippingAddress || 'Store Billing / Jaystambh Chowk, Satna (M.P.) 485001',
    };
    try {
      await setDoc(doc(db, 'orders', order.id, 'private', 'contact'), {
        ...updatedContact,
        updatedAt: serverTimestamp(),
      });
      setOrderContacts((prev) => ({ ...prev, [order.id]: updatedContact }));
      setInvoiceContact((prev) => (invoiceOrder?.id === order.id ? updatedContact : prev));
      showToast(`Updated customer mobile (${cleanPhone}) for ${order.invoiceNumber}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `orders/${order.id}/private/contact`);
    }
  };

  const handleSendOrderWhatsAppPdf = async (order: Order) => {
    setSendingPdfOrderId(order.id);
    try {
      const contact = await fetchOrderContact(order.id);
      if (!contact?.phone || !isValidIndianMobile(contact.phone)) {
        await openOrderInvoice(order);
        showToast('Enter customer 10-digit mobile number to send PDF directly.');
        return;
      }
      const res = await sendInvoicePdfOnWhatsApp(
        order,
        storeSettings,
        contact.phone,
        contact
      );
      if (res.mode !== 'cancelled') {
        setLastWaPdfResult(res);
        showToast(
          res.pdfUrl
            ? `PDF ready for +${res.targetPhone} — direct link prepared.`
            : `Downloaded ${res.fileName} for +${res.targetPhone}.`
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to send PDF invoice.');
    } finally {
      setSendingPdfOrderId(null);
    }
  };

  const handleDownloadOrderPdf = async (order: Order) => {
    setSendingPdfOrderId(order.id);
    try {
      const contact = await fetchOrderContact(order.id);
      const { blob, fileName } = await generateInvoicePdf(order, storeSettings, contact);
      downloadPdfBlob(blob, fileName);
      showToast(`Downloaded ${fileName}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to generate PDF invoice.');
    } finally {
      setSendingPdfOrderId(null);
    }
  };

  const allErpModules: Array<{
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    perm: ErpPermission;
  }> = [
    { id: 'analytics', label: 'ERP Overview & Sales', icon: BarChart3, perm: 'analytics' },
    { id: 'billing', label: 'POS Counter Billing', icon: CreditCard, perm: 'billing' },
    { id: 'inventory', label: 'Inventory & Barcodes', icon: Package, perm: 'inventory' },
    { id: 'catalogs', label: 'Catalogs & Live Sales', icon: Radio, perm: 'inventory' },
    { id: 'orders', label: 'Orders & GST Invoices', icon: Receipt, perm: 'orders' },
    { id: 'courier', label: 'Courier Live Dispatch', icon: Truck, perm: 'courier' },
    { id: 'notifications', label: 'Push & WhatsApp Alerts', icon: Bell, perm: 'campaigns' },
    { id: 'feedback', label: 'Customer Feedback', icon: Star, perm: 'feedback' },
    { id: 'rights', label: 'Admin Rights & RBAC', icon: Shield, perm: 'rights' },
    { id: 'campaigns', label: 'Email Marketing', icon: Mail, perm: 'campaigns' },
    { id: 'prosuite', label: 'Pro Suite, Blogs & Add-ons', icon: Crown, perm: 'branding' },
    { id: 'branding', label: 'Store & Live Links', icon: Settings, perm: 'branding' },
  ];
  const erpModules = allErpModules.filter(
    (m) => isFullAdmin || allowedPerms.includes(m.perm)
  );

  const currentTab: AdminTab = erpModules.some((m) => m.id === activeTab)
    ? activeTab
    : erpModules[0]?.id || 'analytics';

  const sidebarTargetPct =
    annualTargetInr > 0
      ? Math.min(100, Math.round((metrics.totalRevenue / annualTargetInr) * 1000) / 10)
      : 0;

  return (
    <div className="bg-[#070B14] min-h-[calc(100vh-4rem)]">
      <div className="max-w-[1480px] mx-auto px-3 sm:px-5 lg:px-6 py-5">
      <div className="lg:flex lg:items-start lg:gap-5">
        {/* Desktop Dark Executive BI Sidebar */}
        <aside className="hidden lg:flex lg:w-64 shrink-0 flex-col bg-[#0D1321] border border-[#1E293B] p-4 space-y-4 sticky top-4">
          <div className="border-b border-[#1E293B] pb-3.5 flex items-center gap-3">
            <div className="w-9 h-9 bg-[#FF7A18] text-white font-display text-lg font-bold flex items-center justify-center shrink-0 rounded-sm">
              S
            </div>
            <div className="min-w-0">
              <h1 className="text-sm font-bold tracking-wide text-white uppercase truncate">
                {storeSettings.storeName || 'SARI-KA'}
              </h1>
              <p className="text-[10px] font-semibold text-[#FF7A18] tracking-wider uppercase truncate">
                ERP Intelligence
              </p>
            </div>
          </div>

          <nav className="space-y-1" aria-label="Desktop ERP Modules">
            {erpModules.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-sm text-left transition-colors whitespace-nowrap ${
                  currentTab === id
                    ? 'bg-[#FF7A18] text-white font-semibold shadow-sm'
                    : 'text-[#94A3B8] hover:bg-[#161F33] hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </nav>

          {/* Signature Annual Target Progress Widget */}
          <div className="bg-[#101726] border border-[#1E293B] p-3.5 space-y-2">
            <p className="text-[9px] font-semibold tracking-wider text-[#94A3B8] uppercase">
              Annual Target ({new Date().getFullYear()})
            </p>
            <div>
              <p className="text-[10px] text-[#64748B]">Revenue Target</p>
              <p className="font-mono text-base font-bold text-white">
                ₹{annualTargetInr.toLocaleString('en-IN')}
              </p>
            </div>
            <div className="h-2 bg-[#1E293B] overflow-hidden rounded-full">
              <div
                className="h-full bg-gradient-to-r from-[#FF7A18] to-[#FBBF24]"
                style={{ width: `${Math.max(4, Math.min(100, sidebarTargetPct))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[10px]">
              <span className="text-[#CBD5E1] font-mono">
                ₹{metrics.totalRevenue.toLocaleString('en-IN')}
              </span>
              <span className="font-mono font-bold text-[#34D399]">{sidebarTargetPct}%</span>
            </div>
            <div
              className={`px-2 py-1 text-[10px] font-semibold border ${
                sidebarTargetPct >= 50
                  ? 'border-[#14532D] bg-[#0B1D14] text-[#4ADE80]'
                  : 'border-[#1E3A5F] bg-[#0F1E33] text-[#38BDF8]'
              }`}
            >
              ● Status: {sidebarTargetPct >= 75 ? 'On Track' : sidebarTargetPct >= 25 ? 'Growing' : 'Live & Tracking'}
            </div>
          </div>

          <div className="pt-2 border-t border-[#1E293B] space-y-2">
            <button
              type="button"
              onClick={() => openBillingDialog('pos')}
              className="w-full flex items-center justify-center gap-1.5 px-3 py-2 bg-[#FF7A18] text-white text-xs font-bold hover:bg-[#EA6A0E] transition-colors"
            >
              <Receipt className="w-3.5 h-3.5" />
              All-in-One Billing Dialog
            </button>
            {onSwitchToCustomerApp && (
              <button
                type="button"
                onClick={onSwitchToCustomerApp}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 border border-[#334155] bg-[#161F33] text-xs font-medium text-white hover:border-[#FF7A18] transition-colors"
              >
                <Smartphone className="w-3.5 h-3.5" />
                Customer Mobile View
              </button>
            )}
          </div>
        </aside>

        {/* Main ERP Viewport */}
        <div className="flex-1 min-w-0 space-y-5">
          {/* Mobile / Tablet Dark ERP Header & Module Switcher */}
          <div className="lg:hidden bg-[#0D1321] border border-[#1E293B] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 bg-[#FF7A18] text-white font-display text-base font-bold flex items-center justify-center shrink-0">
                  S
                </div>
                <div className="min-w-0">
                  <h1 className="text-sm font-bold text-white uppercase truncate">
                    {storeSettings.storeName || 'SARI-KA'} ERP Intelligence
                  </h1>
                  <p className="text-[10px] text-[#94A3B8] truncate">{user.email}</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openBillingDialog('pos')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FF7A18] text-white text-[11px] font-bold whitespace-nowrap"
                >
                  <Receipt className="w-3 h-3" />
                  Billing Box
                </button>
                {onSwitchToCustomerApp && (
                  <button
                    type="button"
                    onClick={onSwitchToCustomerApp}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#334155] bg-[#161F33] text-white text-[11px] font-medium whitespace-nowrap"
                  >
                    <Smartphone className="w-3 h-3" />
                    Shop
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {erpModules.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border whitespace-nowrap shrink-0 ${
                    currentTab === id
                      ? 'bg-[#FF7A18] text-white border-[#FF7A18]'
                      : 'bg-[#101726] text-[#CBD5E1] border-[#1E293B]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {label}
                </button>
              ))}
            </div>
          </div>

          {notice && (
            <div className="p-3 bg-[#0B1D14] border border-[#22C55E] text-xs font-medium text-[#4ADE80]">
              {notice}
            </div>
          )}

          {/* Tab 1: Dark Executive BI Dashboard + Reports & Live Links */}
          {currentTab === 'analytics' && (
            <div className="space-y-5">
              <ErpExecutiveDashboard
                products={products}
                orders={orders}
                storeSettings={storeSettings}
                availableCatalogs={availableCatalogs}
                annualTargetInr={annualTargetInr}
                onAnnualTargetChange={handleAnnualTargetChange}
                onNavigateTab={setActiveTab}
                onNotify={showToast}
              />

              {/* Daily & Monthly Sales Report Downloads */}
              <SalesReportsPanel
                orders={orders}
                storeSettings={storeSettings}
                onNotify={showToast}
              />

              <LiveAppLinksPanel
                storeSettings={storeSettings}
                onLaunchErp={() => setActiveTab('billing')}
                onLaunchErpModule={(mod) => setActiveTab(mod)}
                onLaunchMobileCustomer={onSwitchToCustomerApp}
                onOpenCustomerDownloadPreview={onOpenCustomerDownloadModal}
                onNotify={showToast}
              />
            </div>
          )}

          {/* Tab: POS Counter Billing */}
          {currentTab === 'billing' && (
            <ErpPosBillingPanel
              user={user}
              products={products}
              storeSettings={storeSettings}
              pincodeRules={pincodeRules}
              onOpenBillingDialog={openBillingDialog}
              onNotify={showToast}
            />
          )}

          {/* Tab: Courier Live Dispatch & Updates */}
          {currentTab === 'courier' && (
            <CourierDispatchPanel
              orders={orders}
              storeSettings={storeSettings}
              isErpOperator={isAdmin}
              onNotify={showToast}
            />
          )}

          {/* Tab: Customer Feedback & Admin Reply */}
          {currentTab === 'feedback' && (
            <CustomerFeedbackView
              user={user}
              profile={profile}
              feedbackList={feedbackList}
              products={products}
              orders={orders}
              isErpOperator={isAdmin}
              onSignIn={onSignIn}
              onNotify={showToast}
            />
          )}

          {/* Tab: Admin Rights & RBAC */}
          {currentTab === 'rights' && (
            <AdminRightsPanel
              currentUser={user}
              isFullAdmin={isFullAdmin}
              onNotify={showToast}
            />
          )}

          {/* Tab: Customer Push Notifications & Twice-Weekly WhatsApp Automation */}
          {currentTab === 'notifications' && (
            <NotificationsAndWhatsappPanel
              user={user}
              storeSettings={storeSettings}
              products={products}
              isFullAdmin={isFullAdmin}
              onNotify={showToast}
            />
          )}

          {/* Tab: Pro Business Suite, Blogs, Refer & Earn, Logistics & Optional Add-ons */}
          {currentTab === 'prosuite' && (
            <ProSuitePanel
              storeSettings={storeSettings}
              products={products}
              orders={orders}
              pages={storePages}
              staffCount={staffCount}
              isFullAdmin={isFullAdmin}
              onOpenRightsTab={() => setActiveTab('rights')}
              onOpenWhatsappTab={() => setActiveTab('notifications')}
              onNotify={showToast}
            />
          )}

          {/* Tab: Dedicated Catalogs & Live Sales Studio */}
          {currentTab === 'catalogs' && (
            <div className="space-y-4">
              <div className="bg-white border border-[#E5E0D8] p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
                    Catalogs &amp; Live Sales
                  </h2>
                  <p className="text-xs text-[#57534E]">
                    Add/remove catalogs, change category-wise cover pictures, add/remove products, and launch live sales.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('inventory')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#E5E0D8] bg-[#FAF8F5] text-xs font-medium text-[#1C1917] hover:border-[#8B1E24]"
                >
                  <Package className="w-3.5 h-3.5 text-[#8B1E24]" />
                  Go to Inventory &amp; Add Products
                </button>
              </div>
              <CatalogAndLiveSalePanel
                storeSettings={storeSettings}
                products={products}
                isFullAdmin={isFullAdmin}
                onNotify={showToast}
                onQuickAddProductToCategory={(cat) => {
                  handleCategoryChange(cat);
                  setActiveTab('inventory');
                  setInventoryMode('single');
                }}
                onEditProduct={openEditProduct}
              />
            </div>
          )}

      {/* Tab: Inventory & Product Add/Edit/Multi-Add/Remove */}
      {currentTab === 'inventory' && (
        <div className="space-y-6">
          {/* Always-visible Catalogs & Live Sales Studio Header */}
          <div className="border border-[#D8B4FE] bg-[#FAF5FC]">
            <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#E9D5FF]">
              <div className="flex flex-wrap items-center gap-2">
                <Radio className="w-4 h-4 text-[#7E22CE]" />
                <span className="text-xs font-bold text-[#1C1917]">
                  Multiple Catalogs Add/Remove &amp; Live Sales Studio
                </span>
                <span className="font-mono text-[10px] px-2 py-0.5 bg-white border border-[#D8B4FE] text-[#7E22CE]">
                  {availableCatalogs.length} Catalogs
                </span>
                {storeSettings.liveSale?.active && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FEF2F2] border border-[#FCA5A5] text-[10px] font-bold text-[#991B1B]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#DC2626] animate-pulse" />
                    LIVE SALE ON
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowCatalogStudioInInventory((prev) => !prev)}
                className="px-2.5 py-1 bg-white border border-[#D8B4FE] text-[11px] font-semibold text-[#7E22CE] hover:bg-[#7E22CE] hover:text-white transition-colors"
              >
                {showCatalogStudioInInventory ? 'Hide Panel' : 'Open Panel'}
              </button>
            </div>
            {showCatalogStudioInInventory && inventoryMode !== 'catalogs' && (
              <div className="p-4 bg-[#FAF8F5]">
                <CatalogAndLiveSalePanel
                  storeSettings={storeSettings}
                  products={products}
                  isFullAdmin={isFullAdmin}
                  onNotify={showToast}
                  onQuickAddProductToCategory={(cat) => {
                    handleCategoryChange(cat);
                    setInventoryMode('single');
                  }}
                  onEditProduct={openEditProduct}
                />
              </div>
            )}
          </div>

          {/* Mode Bar */}
          <div className="bg-white border border-[#E5E0D8] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setInventoryMode('single')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border ${
                  inventoryMode === 'single'
                    ? 'bg-[#8B1E24] text-white border-[#8B1E24]'
                    : 'bg-white text-[#57534E] border-[#E5E0D8]'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Single Product Add
              </button>
              <button
                type="button"
                onClick={() => setInventoryMode('batch')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border ${
                  inventoryMode === 'batch'
                    ? 'bg-[#8B1E24] text-white border-[#8B1E24]'
                    : 'bg-white text-[#57534E] border-[#E5E0D8]'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                Multiple Products Add ({batchRows.length})
              </button>
              <button
                type="button"
                onClick={() => setInventoryMode('catalogs')}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border ${
                  inventoryMode === 'catalogs'
                    ? 'bg-gradient-to-r from-[#7E22CE] to-[#8B1E24] text-white border-[#7E22CE]'
                    : 'bg-[#FAF5FC] text-[#7E22CE] border-[#D8B4FE] hover:border-[#7E22CE]'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                Catalogs &amp; Live Sales ({availableCatalogs.length})
                {storeSettings.liveSale?.active && (
                  <span className="w-2 h-2 rounded-full bg-[#DC2626] animate-pulse" />
                )}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPosVerifyScanner(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1C1917] text-white text-xs font-medium hover:bg-[#8B1E24] transition-colors"
              >
                <ScanLine className="w-3.5 h-3.5" />
                Scan Barcode to Verify &amp; Bill
              </button>
              <button
                type="button"
                disabled={filteredInventory.length === 0}
                onClick={() => {
                  setBarcodePrintTitle(
                    inventoryQuery.trim()
                      ? `Filtered Product Barcodes (${filteredInventory.length})`
                      : `All Product Barcodes (${filteredInventory.length})`
                  );
                  setBarcodePrintProducts(filteredInventory);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#8B1E24] bg-[#FAF8F5] text-[#8B1E24] text-xs font-medium hover:bg-[#8B1E24] hover:text-white disabled:opacity-50 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                Print All Barcodes ({filteredInventory.length})
              </button>
              <button
                type="button"
                onClick={() => void handleSeedCatalog()}
                className="px-3 py-1.5 border border-[#E5E0D8] text-xs hover:border-[#8B1E24]"
              >
                Sync Default Multi-Catalogs
              </button>
            </div>
          </div>

          {verifiedScanResult && (
            <div
              className={`border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                verifiedScanResult.product
                  ? 'bg-[#F0FDF4] border-[#BBF7D0]'
                  : 'bg-[#FEF2F2] border-[#FCA5A5]'
              }`}
            >
              {verifiedScanResult.product ? (
                <>
                  <div className="flex items-center gap-3 min-w-0">
                    {verifiedScanResult.product.imageUrl && (
                      <img
                        src={verifiedScanResult.product.imageUrl}
                        alt={verifiedScanResult.product.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 object-cover border border-[#BBF7D0] bg-white shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#166534] flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Verified Product Match · Barcode {verifiedScanResult.code}
                      </p>
                      <p className="text-sm font-semibold text-[#1C1917] truncate mt-0.5">
                        {verifiedScanResult.product.name} [{verifiedScanResult.product.category || 'Saree'}]
                      </p>
                      <p className="text-xs text-[#57534E] font-mono tabular-nums">
                        SKU: {verifiedScanResult.product.sku} · ₹
                        {verifiedScanResult.product.priceInr.toLocaleString('en-IN')} · Stock:{' '}
                        {verifiedScanResult.product.stock}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onAddToBillingBag && verifiedScanResult.product.stock > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (verifiedScanResult.product) {
                            onAddToBillingBag(verifiedScanResult.product);
                            showToast(`Added ${verifiedScanResult.product.name} to customer bill.`);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B]"
                      >
                        <ShoppingBag className="w-3.5 h-3.5" />
                        Add to Bill &amp; Open Checkout
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (verifiedScanResult.product) {
                          setBarcodePrintTitle(`Sticker: ${verifiedScanResult.product.name}`);
                          setBarcodePrintProducts([verifiedScanResult.product]);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-3 py-2 border border-[#166534] bg-white text-[#166534] text-xs font-medium"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      Print Sticker
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPosVerifyScanner(true)}
                      className="px-3 py-2 border border-[#E5E0D8] bg-white text-xs text-[#57534E]"
                    >
                      Scan Next
                    </button>
                    <button
                      type="button"
                      onClick={() => setVerifiedScanResult(null)}
                      aria-label="Dismiss verified product banner"
                      className="p-1.5 text-[#57534E] hover:text-[#1C1917]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <p className="text-xs font-semibold text-[#991B1B]">
                      Verification Failed — Barcode &ldquo;{verifiedScanResult.code}&rdquo; not found in inventory
                    </p>
                    <p className="text-[11px] text-[#7F1D1D] mt-0.5">
                      Ensure the product is registered in the catalog or assign this barcode to a new item.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setNewBarcode(verifiedScanResult.code);
                        setInventoryMode('single');
                        setVerifiedScanResult(null);
                      }}
                      className="px-3 py-1.5 bg-[#8B1E24] text-white text-xs font-medium"
                    >
                      Assign to New Product
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPosVerifyScanner(true)}
                      className="px-3 py-1.5 border border-[#FCA5A5] bg-white text-xs text-[#991B1B]"
                    >
                      Retry Scan
                    </button>
                    <button
                      type="button"
                      onClick={() => setVerifiedScanResult(null)}
                      className="p-1.5 text-[#991B1B]"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {inventoryMode === 'catalogs' && (
            <CatalogAndLiveSalePanel
              storeSettings={storeSettings}
              products={products}
              isFullAdmin={isFullAdmin}
              onNotify={showToast}
            />
          )}

          {inventoryMode === 'batch' && (
            <form
              onSubmit={(e) => void handleBatchSubmit(e)}
              className="bg-white border border-[#E5E0D8] p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
                    Multiple Catalogs &amp; Products Batch Add
                  </h2>
                  <p className="text-xs text-[#57534E]">
                    Add products across all active catalogs ({availableCatalogs.join(', ')}) together with multi-size, multi-color, and multiple catalogue photos.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {availableCatalogs.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() =>
                        setBatchRows((prev) => [...prev, createEmptyBatchRow(prev.length, cat)])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#E5E0D8] bg-[#FAF8F5] text-[11px] font-medium hover:border-[#8B1E24]"
                    >
                      <Plus className="w-3 h-3 text-[#8B1E24]" />
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-4">
                {batchRows.map((row, idx) => {
                  const rowPreset =
                    CATEGORY_PRESET_DEFAULTS[row.category] || CATEGORY_PRESET_DEFAULTS.Saree;
                  return (
                    <div
                      key={row.localId}
                      className="p-4 border border-[#E5E0D8] bg-[#FAF8F5] space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono font-semibold text-[#8B1E24]">
                            ITEM #{idx + 1}
                          </span>
                          <select
                            value={row.category}
                            onChange={(e) => {
                              const nextCat = e.target.value;
                              const nextPreset =
                                CATEGORY_PRESET_DEFAULTS[nextCat] || CATEGORY_PRESET_DEFAULTS.Saree;
                              updateBatchRow(row.localId, {
                                category: nextCat,
                                weave: nextPreset.defaultWeave,
                                fabric: nextPreset.defaultFabric,
                                sizes: [...nextPreset.defaultSizes],
                                colors: [...nextPreset.defaultColors],
                              });
                            }}
                            className="px-2.5 py-1 bg-white border border-[#E5E0D8] text-xs font-medium text-[#1C1917]"
                          >
                            {availableCatalogs.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setBatchRows((prev) => [
                                ...prev,
                                {
                                  ...row,
                                  localId: `row_${Date.now()}_${prev.length}`,
                                  sku: '',
                                  barcode: '',
                                },
                              ])
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 border border-[#E5E0D8] bg-white text-[11px] text-[#57534E] hover:text-[#1C1917]"
                          >
                            <Copy className="w-3 h-3" />
                            Duplicate
                          </button>
                          {batchRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setBatchRows((prev) =>
                                  prev.filter((item) => item.localId !== row.localId)
                                )
                              }
                              aria-label={`Remove row ${idx + 1}`}
                              className="p-1 text-[#78716C] hover:text-[#B91C1C]"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                        <input
                          type="text"
                          required
                          value={row.name}
                          onChange={(e) => updateBatchRow(row.localId, { name: e.target.value })}
                          placeholder={`${row.category} Title *`}
                          className="lg:col-span-2 px-3 py-2 bg-white border border-[#E5E0D8] text-xs"
                        />
                        <input
                          type="text"
                          value={row.sku}
                          onChange={(e) => updateBatchRow(row.localId, { sku: e.target.value })}
                          placeholder="SKU (auto if blank)"
                          className="px-3 py-2 bg-white border border-[#E5E0D8] text-xs font-mono"
                        />
                        <input
                          type="text"
                          value={row.weave}
                          onChange={(e) => updateBatchRow(row.localId, { weave: e.target.value })}
                          placeholder="Style / Weave"
                          className="px-3 py-2 bg-white border border-[#E5E0D8] text-xs"
                        />
                        <input
                          type="text"
                          value={row.fabric}
                          onChange={(e) => updateBatchRow(row.localId, { fabric: e.target.value })}
                          placeholder="Fabric"
                          className="px-3 py-2 bg-white border border-[#E5E0D8] text-xs"
                        />
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {/* Batch Row Multi-Colors */}
                        <div className="p-2.5 bg-white border border-[#E5E0D8] space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-[#57534E]">
                            <span className="font-medium text-[#1C1917]">
                              Colors ({row.colors.length})
                            </span>
                            <input
                              type="text"
                              value={row.colors.join(', ')}
                              onChange={(e) =>
                                updateBatchRow(row.localId, {
                                  colors: e.target.value.split(',').map((s) => s.trim()),
                                })
                              }
                              placeholder="Comma separated colors"
                              className="w-48 px-2 py-0.5 border border-[#E5E0D8] text-[11px]"
                            />
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {QUICK_COLORS.slice(0, 8).map((c) => {
                              const active = row.colors.includes(c);
                              return (
                                <button
                                  key={c}
                                  type="button"
                                  onClick={() =>
                                    updateBatchRow(row.localId, {
                                      colors: active
                                        ? row.colors.filter((x) => x !== c)
                                        : [...row.colors, c],
                                    })
                                  }
                                  className={`px-2 py-0.5 text-[10px] border ${
                                    active
                                      ? 'border-[#8B1E24] bg-[#FDF2F2] text-[#8B1E24] font-medium'
                                      : 'border-[#E5E0D8] text-[#78716C]'
                                  }`}
                                >
                                  {c}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Batch Row Multi-Sizes */}
                        <div className="p-2.5 bg-white border border-[#E5E0D8] space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-[#57534E]">
                            <span className="font-medium text-[#1C1917]">
                              Sizes ({row.sizes.length})
                            </span>
                            <input
                              type="text"
                              value={row.sizes.join(', ')}
                              onChange={(e) =>
                                updateBatchRow(row.localId, {
                                  sizes: e.target.value.split(',').map((s) => s.trim()),
                                })
                              }
                              placeholder="Comma separated sizes"
                              className="w-48 px-2 py-0.5 border border-[#E5E0D8] text-[11px]"
                            />
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {rowPreset.quickSizes.map((sz) => {
                              const active = row.sizes.includes(sz);
                              return (
                                <button
                                  key={sz}
                                  type="button"
                                  onClick={() =>
                                    updateBatchRow(row.localId, {
                                      sizes: active
                                        ? row.sizes.filter((x) => x !== sz)
                                        : [...row.sizes, sz],
                                    })
                                  }
                                  className={`px-2 py-0.5 text-[10px] border ${
                                    active
                                      ? 'border-[#8B1E24] bg-[#FDF2F2] text-[#8B1E24] font-medium'
                                      : 'border-[#E5E0D8] text-[#78716C]'
                                  }`}
                                >
                                  {sz}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                        <input
                          type="number"
                          min={1}
                          required
                          value={row.priceInr}
                          onChange={(e) => updateBatchRow(row.localId, { priceInr: e.target.value })}
                          placeholder="Price ₹"
                          className="px-3 py-2 bg-white border border-[#E5E0D8] text-xs font-mono"
                        />
                        <input
                          type="number"
                          min={1}
                          value={row.mrpInr}
                          onChange={(e) => updateBatchRow(row.localId, { mrpInr: e.target.value })}
                          placeholder="MRP ₹"
                          className="px-3 py-2 bg-white border border-[#E5E0D8] text-xs font-mono"
                        />
                        <input
                          type="number"
                          min={0}
                          required
                          value={row.stock}
                          onChange={(e) => updateBatchRow(row.localId, { stock: e.target.value })}
                          placeholder="Stock"
                          className="px-3 py-2 bg-white border border-[#E5E0D8] text-xs font-mono"
                        />
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value && row.galleryImages.length < 6) {
                              updateBatchRow(row.localId, {
                                galleryImages: [...row.galleryImages, e.target.value],
                              });
                            }
                          }}
                          className="px-3 py-2 bg-white border border-[#E5E0D8] text-xs"
                        >
                          <option value="">+ Add Preset Photo ({row.galleryImages.length}/6)</option>
                          {STUDIO_PRESET_IMAGES.map((img) => (
                            <option key={img.url} value={img.url}>
                              {img.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Batch Row Multiple Catalogue Images Upload */}
                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-center">
                        <div className="p-2.5 bg-white border border-[#E5E0D8] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-[#1C1917]">
                              Catalogue Photos ({row.galleryImages.length}/6)
                            </span>
                            <label className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF8F5] border border-[#E5E0D8] text-xs cursor-pointer hover:border-[#8B1E24] whitespace-nowrap">
                              <ImagePlus className="w-3.5 h-3.5 text-[#8B1E24]" />
                              Upload Multiple Photos
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                onChange={(e) => {
                                  const files = e.target.files;
                                  if (files && files.length > 0) {
                                    void processMultipleProductFiles(
                                      files,
                                      row.galleryImages,
                                      (merged) =>
                                        updateBatchRow(row.localId, { galleryImages: merged })
                                    );
                                  }
                                  e.target.value = '';
                                }}
                                className="hidden"
                              />
                            </label>
                          </div>
                          {row.galleryImages.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {row.galleryImages.map((imgUrl, imgIdx) => (
                                <div key={`${imgIdx}_${imgUrl.slice(0, 20)}`} className="relative group">
                                  <img
                                    src={imgUrl}
                                    alt={`Item ${idx + 1} photo ${imgIdx + 1}`}
                                    referrerPolicy="no-referrer"
                                    className="w-11 h-11 object-cover border border-[#E5E0D8]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() =>
                                      updateBatchRow(row.localId, {
                                        galleryImages: row.galleryImages.filter((_, i) => i !== imgIdx),
                                      })
                                    }
                                    aria-label="Remove photo"
                                    className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-[#1C1917] text-white text-[10px] flex items-center justify-center"
                                  >
                                    ×
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={row.videoUrl.startsWith('data:') ? '(Uploaded Video File)' : row.videoUrl}
                            onChange={(e) => updateBatchRow(row.localId, { videoUrl: e.target.value })}
                            placeholder="Video URL (MP4/WebM optional)"
                            className="flex-1 px-3 py-2 bg-white border border-[#E5E0D8] text-xs"
                          />
                          <label className="inline-flex items-center gap-1 px-2.5 py-2 bg-white border border-[#E5E0D8] text-xs cursor-pointer hover:border-[#8B1E24] whitespace-nowrap">
                            <Film className="w-3.5 h-3.5 text-[#8B1E24]" />
                            Video
                            <input
                              type="file"
                              accept="video/*"
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                if (file) {
                                  readMediaFile(file, 220_000, 'product video', (url) =>
                                    updateBatchRow(row.localId, { videoUrl: url })
                                  );
                                }
                              }}
                              className="hidden"
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <span className="text-xs text-[#57534E]">
                  Ready to add {batchRows.filter((r) => r.name.trim().length >= 2).length} valid item(s) across catalogs
                </span>
                <button
                  type="submit"
                  disabled={batchSubmitting}
                  className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] disabled:opacity-60"
                >
                  <Layers className="w-3.5 h-3.5" />
                  {batchSubmitting
                    ? 'Adding Multi-Catalog Batch...'
                    : `Add All ${batchRows.length} Products to Inventory`}
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {inventoryMode === 'single' && (
              <form
                onSubmit={(e) => void handleAddProduct(e)}
                className="lg:col-span-5 bg-white border border-[#E5E0D8] p-6 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
                    Add Catalog Product
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowScanner(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#E5E0D8] text-xs"
                  >
                    <ScanLine className="w-3.5 h-3.5 text-[#8B1E24]" />
                    Scan
                  </button>
                </div>

                {/* Catalog Category Dropdown + Quick Chips */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="block text-[11px] font-medium text-[#57534E]">
                      Select Catalog Category
                    </label>
                    <button
                      type="button"
                      onClick={() => setInventoryMode('catalogs')}
                      className="text-[11px] font-semibold text-[#7E22CE] hover:text-[#8B1E24]"
                    >
                      + Add / Remove Catalogs
                    </button>
                  </div>
                  <select
                    aria-label="Select catalog category"
                    value={availableCatalogs.includes(newCategory) ? newCategory : availableCatalogs[0] || 'Saree'}
                    onChange={(e) => handleCategoryChange(e.target.value)}
                    className="w-full px-3 py-2 bg-white border border-[#E5E0D8] text-xs font-medium text-[#1C1917] focus:outline-none focus:border-[#8B1E24]"
                  >
                    {availableCatalogs.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <div className="flex flex-wrap gap-1.5">
                    {availableCatalogs.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => handleCategoryChange(cat)}
                        className={`px-2.5 py-1 text-[11px] font-medium border ${
                          newCategory === cat
                            ? 'bg-[#8B1E24] text-white border-[#8B1E24]'
                            : 'bg-[#FAF8F5] text-[#57534E] border-[#E5E0D8] hover:text-[#1C1917]'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={newSku}
                    onChange={(e) => setNewSku(e.target.value)}
                    placeholder="SKU (auto if blank)"
                    className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
                  />
                  <input
                    type="text"
                    value={newBarcode}
                    onChange={(e) => setNewBarcode(e.target.value)}
                    placeholder="Barcode (auto if blank)"
                    className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
                  />
                </div>

                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder={`${newCategory} Title (e.g. Rajwadi Zardozi Bridal Lehenga)`}
                  className="w-full px-3 py-2 border border-[#E5E0D8] text-sm"
                />

                <div className="grid grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={newWeave}
                    onChange={(e) => setNewWeave(e.target.value)}
                    placeholder={
                      CATEGORY_PRESET_DEFAULTS[newCategory]?.weavePlaceholder || 'Style / Weave'
                    }
                    className="px-3 py-2 border border-[#E5E0D8] text-xs"
                  />
                  <input
                    type="text"
                    value={newOrigin}
                    onChange={(e) => setNewOrigin(e.target.value)}
                    placeholder="Origin (e.g. Satna, M.P.)"
                    className="px-3 py-2 border border-[#E5E0D8] text-xs"
                  />
                </div>

                <input
                  type="text"
                  value={newFabric}
                  onChange={(e) => setNewFabric(e.target.value)}
                  placeholder="Fabric / Material"
                  className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
                />

                {/* Multiple Color Options Selector */}
                <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D8] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#1C1917]">
                      Color Options ({newColors.length} selected)
                    </span>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={customColorInput}
                        onChange={(e) => setCustomColorInput(e.target.value)}
                        placeholder="Custom color"
                        className="w-28 px-2 py-0.5 bg-white border border-[#E5E0D8] text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const val = customColorInput.trim();
                          if (val && !newColors.includes(val) && newColors.length < 12) {
                            setNewColors((prev) => [...prev, val]);
                            setCustomColorInput('');
                          }
                        }}
                        className="px-2 py-0.5 bg-white border border-[#E5E0D8] text-[11px] font-medium hover:border-[#8B1E24]"
                      >
                        + Add
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {Array.from(new Set([...QUICK_COLORS, ...newColors])).map((c) => {
                      const selected = newColors.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() =>
                            setNewColors((prev) =>
                              selected ? prev.filter((x) => x !== c) : [...prev, c].slice(0, 12)
                            )
                          }
                          className={`px-2 py-0.5 text-[10px] border ${
                            selected
                              ? 'border-[#8B1E24] bg-white text-[#8B1E24] font-medium'
                              : 'border-[#E5E0D8] text-[#78716C]'
                          }`}
                        >
                          {selected ? `✓ ${c}` : c}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Multiple Size Options Selector */}
                <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D8] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#1C1917]">
                      Size Options for {newCategory} ({newSizes.length} selected)
                    </span>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={customSizeInput}
                        onChange={(e) => setCustomSizeInput(e.target.value)}
                        placeholder="Custom size"
                        className="w-28 px-2 py-0.5 bg-white border border-[#E5E0D8] text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const val = customSizeInput.trim();
                          if (val && !newSizes.includes(val) && newSizes.length < 12) {
                            setNewSizes((prev) => [...prev, val]);
                            setCustomSizeInput('');
                          }
                        }}
                        className="px-2 py-0.5 bg-white border border-[#E5E0D8] text-[11px] font-medium hover:border-[#8B1E24]"
                      >
                        + Add
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {Array.from(
                      new Set([
                        ...(CATEGORY_PRESET_DEFAULTS[newCategory]?.quickSizes || []),
                        ...newSizes,
                      ])
                    ).map((sz) => {
                      const selected = newSizes.includes(sz);
                      return (
                        <button
                          key={sz}
                          type="button"
                          onClick={() =>
                            setNewSizes((prev) =>
                              selected ? prev.filter((x) => x !== sz) : [...prev, sz].slice(0, 12)
                            )
                          }
                          className={`px-2 py-0.5 text-[10px] border ${
                            selected
                              ? 'border-[#8B1E24] bg-white text-[#8B1E24] font-medium'
                              : 'border-[#E5E0D8] text-[#78716C]'
                          }`}
                        >
                          {selected ? `✓ ${sz}` : sz}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <input
                    type="number"
                    required
                    min={1}
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    placeholder="Price ₹"
                    className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
                  />
                  <input
                    type="number"
                    min={1}
                    value={newMrp}
                    onChange={(e) => setNewMrp(e.target.value)}
                    placeholder="MRP ₹"
                    className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
                  />
                  <input
                    type="number"
                    required
                    min={0}
                    value={newStock}
                    onChange={(e) => setNewStock(e.target.value)}
                    placeholder="Stock"
                    className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
                  />
                </div>

                {/* Multiple Catalogue Images Upload / URL / Presets */}
                <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D8] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#1C1917]">
                      Catalogue Images ({newGalleryImages.length}/6) — Upload Multiple
                    </span>
                    <label className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#E5E0D8] text-[11px] font-medium cursor-pointer hover:border-[#8B1E24]">
                      <ImagePlus className="w-3.5 h-3.5 text-[#8B1E24]" />
                      Upload Photos
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        onChange={(e) => {
                          const files = e.target.files;
                          if (files && files.length > 0) {
                            void processMultipleProductFiles(
                              files,
                              newGalleryImages,
                              setNewGalleryImages
                            );
                          }
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {newGalleryImages.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {newGalleryImages.map((imgUrl, idx) => (
                        <div key={`${idx}_${imgUrl.slice(0, 20)}`} className="relative">
                          <img
                            src={imgUrl}
                            alt={`Catalogue preview ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            className={`w-14 h-14 object-cover border bg-white ${
                              idx === 0 ? 'border-[#8B1E24] ring-1 ring-[#8B1E24]' : 'border-[#E5E0D8]'
                            }`}
                          />
                          {idx === 0 && (
                            <span className="absolute bottom-0 left-0 right-0 bg-[#8B1E24] text-white text-[9px] text-center leading-tight">
                              Cover
                            </span>
                          )}
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setNewGalleryImages((prev) => [
                                  imgUrl,
                                  ...prev.filter((_, i) => i !== idx),
                                ])
                              }
                              title="Make cover photo"
                              className="absolute bottom-0 left-0 bg-black/70 text-white text-[9px] px-1"
                            >
                              Cover
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setNewGalleryImages((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Remove catalogue image"
                            className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-[#1C1917] text-white text-[10px] flex items-center justify-center"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    <select
                      value=""
                      onChange={(e) => {
                        if (e.target.value && newGalleryImages.length < 6) {
                          setNewGalleryImages((prev) => [...prev, e.target.value]);
                        }
                      }}
                      className="px-2.5 py-1.5 border border-[#E5E0D8] text-xs bg-white"
                    >
                      <option value="">+ Add Studio Preset Photo</option>
                      {STUDIO_PRESET_IMAGES.map((img) => (
                        <option key={img.url} value={img.url}>
                          {img.label}
                        </option>
                      ))}
                    </select>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        value={customImageUrlInput}
                        onChange={(e) => setCustomImageUrlInput(e.target.value)}
                        placeholder="Paste image URL..."
                        className="flex-1 min-w-0 px-2.5 py-1.5 border border-[#E5E0D8] text-xs bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const u = customImageUrlInput.trim();
                          if (u && newGalleryImages.length < 6) {
                            setNewGalleryImages((prev) => [...prev, u]);
                            setCustomImageUrlInput('');
                          }
                        }}
                        className="px-2.5 py-1.5 border border-[#E5E0D8] bg-white text-xs font-medium hover:border-[#8B1E24]"
                      >
                        Add
                      </button>
                    </div>
                  </div>
                </div>

                {/* Product Video Upload / URL */}
                <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D8] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-[#1C1917]">
                      Product Video (MP4/WebM URL or Clip &lt;220KB)
                    </span>
                    <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#E5E0D8] text-[11px] cursor-pointer hover:border-[#8B1E24]">
                      <Film className="w-3 h-3 text-[#8B1E24]" />
                      Upload Video
                      <input
                        type="file"
                        accept="video/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            readMediaFile(file, 220_000, 'product video', (url) =>
                              setNewVideoUrl(url)
                            );
                          }
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newVideoUrl.startsWith('data:') ? '(Uploaded Video File)' : newVideoUrl}
                      onChange={(e) => setNewVideoUrl(e.target.value)}
                      placeholder="Paste MP4/WebM video URL (optional)"
                      className="flex-1 px-2.5 py-1.5 border border-[#E5E0D8] text-xs bg-white"
                    />
                    {newVideoUrl && (
                      <button
                        type="button"
                        onClick={() => setNewVideoUrl('')}
                        className="px-2.5 py-1.5 border border-[#E5E0D8] bg-white text-xs text-[#B91C1C]"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  {newVideoUrl && (
                    <video
                      src={newVideoUrl}
                      controls
                      muted
                      playsInline
                      className="w-full max-h-32 bg-black object-cover"
                    />
                  )}
                </div>

                <textarea
                  rows={2}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Craftsmanship & catalog details..."
                  className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
                />

                <button
                  type="submit"
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add {newCategory} to Catalog
                </button>
              </form>
            )}

            <div
              className={`${
                inventoryMode === 'single' ? 'lg:col-span-7' : 'lg:col-span-12'
              } bg-white border border-[#E5E0D8] p-6 space-y-4`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
                  Live Inventory Ledger ({filteredInventory.length})
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={filteredInventory.length === 0}
                    onClick={() => {
                      setBarcodePrintTitle(
                        inventoryQuery.trim()
                          ? `Filtered Product Barcodes (${filteredInventory.length})`
                          : `All Product Barcodes (${filteredInventory.length})`
                      );
                      setBarcodePrintProducts(filteredInventory);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#8B1E24] text-[#8B1E24] text-xs font-medium hover:bg-[#8B1E24] hover:text-white disabled:opacity-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Barcodes
                  </button>
                  <input
                    type="search"
                    value={inventoryQuery}
                    onChange={(e) => setInventoryQuery(e.target.value)}
                    placeholder="Search catalog, SKU, color, size, barcode..."
                    className="w-56 sm:w-64 px-3 py-1.5 border border-[#E5E0D8] text-xs focus:outline-none focus:border-[#8B1E24]"
                  />
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-y border-[#E5E0D8] text-[#78716C]">
                      <th className="py-2 pr-3 font-medium">Catalog Item, Colors, Sizes & Barcode</th>
                      <th className="py-2 pr-3 font-medium text-right">Price</th>
                      <th className="py-2 pr-3 font-medium text-center">Stock</th>
                      <th className="py-2 pr-3 font-medium text-center">Status</th>
                      <th className="py-2 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E0D8]">
                    {filteredInventory.map((p) => {
                      const photoCount = Math.max(1, p.galleryImages?.length || (p.imageUrl ? 1 : 0));
                      const colorSummary = p.colors?.length ? p.colors.join(', ') : p.color || 'Heritage';
                      const sizeSummary = p.sizes?.length ? p.sizes.join(', ') : p.size || 'Free Size';
                      return (
                        <tr key={p.id}>
                          <td className="py-3 pr-3">
                            <div className="flex items-start gap-3">
                              {p.imageUrl ? (
                                <img
                                  src={p.imageUrl}
                                  alt={p.name}
                                  referrerPolicy="no-referrer"
                                  className="w-12 h-12 object-cover border border-[#E5E0D8] shrink-0 bg-[#FAF8F5]"
                                />
                              ) : (
                                <div className="w-12 h-12 border border-[#E5E0D8] bg-[#FAF8F5] shrink-0" />
                              )}
                              <div>
                                <p className="font-semibold text-[#1C1917] flex flex-wrap items-center gap-1.5">
                                  <span>{p.name}</span>
                                  <span className="text-[10px] font-mono text-[#8B1E24]">
                                    [{p.category || 'Saree'}]
                                  </span>
                                  {photoCount > 1 && (
                                    <span className="text-[10px] font-mono text-[#57534E]">
                                      · {photoCount} photos
                                    </span>
                                  )}
                                  {p.videoUrl && (
                                    <Film
                                      className="w-3.5 h-3.5 text-[#8B1E24]"
                                      aria-label="Has product video"
                                    />
                                  )}
                                </p>
                                <p className="text-[#78716C] mb-1">
                                  {p.weave} · Colors: {colorSummary} · Sizes: {sizeSummary} ·{' '}
                                  <span className="font-mono">{p.sku}</span>
                                </p>
                                <SvgBarcode code={p.barcode} height={18} />
                              </div>
                            </div>
                          </td>
                        <td className="py-3 pr-3 text-right font-mono tabular-nums">
                          ₹{p.priceInr.toLocaleString('en-IN')}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleAdjustStock(p, -1)}
                              className="w-6 h-6 border border-[#E5E0D8] hover:border-[#8B1E24]"
                            >
                              -
                            </button>
                            <span className="font-mono w-7 text-center tabular-nums">
                              {p.stock}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleAdjustStock(p, 1)}
                              className="w-6 h-6 border border-[#E5E0D8] hover:border-[#8B1E24]"
                            >
                              +
                            </button>
                          </div>
                        </td>
                        <td className="py-3 pr-3 text-center">
                          <button
                            type="button"
                            onClick={() => void handleToggleProductActive(p)}
                            className={`px-2 py-0.5 border text-[11px] font-mono ${
                              p.active
                                ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]'
                                : 'border-[#E5E0D8] bg-[#FAF8F5] text-[#78716C]'
                            }`}
                          >
                            {p.active ? 'ACTIVE' : 'HIDDEN'}
                          </button>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setBarcodePrintTitle(`Sticker Label: ${p.name}`);
                                setBarcodePrintProducts([p]);
                              }}
                              aria-label={`Print barcode for ${p.name}`}
                              title="Print Barcode Sticker"
                              className="p-1.5 text-[#57534E] hover:text-[#8B1E24]"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditProduct(p)}
                              aria-label={`Edit ${p.name}`}
                              className="p-1.5 text-[#57534E] hover:text-[#8B1E24]"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleRemoveProduct(p)}
                              aria-label={`Delete ${p.name}`}
                              className="p-1.5 text-[#78716C] hover:text-[#B91C1C]"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab: Orders, Courier, Cash/QR Payment & WhatsApp PDF Invoices */}
      {currentTab === 'orders' && (
        <div className="space-y-6">
          <SalesReportsPanel
            orders={orders}
            storeSettings={storeSettings}
            onNotify={showToast}
          />
          <div className="bg-white border border-[#E5E0D8] p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
                Order Fulfillment, GST Toggle &amp; WhatsApp PDF Billing
              </h2>
              <span className="text-xs text-[#78716C]">
                PDF includes Logo, Shop &amp; Billing Address, Items, UPI QR &amp; GST
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowPosVerifyScanner(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] self-start sm:self-auto"
            >
              <ScanLine className="w-3.5 h-3.5" />
              Scan Barcode for Billing
            </button>
          </div>
          {lastWaPdfResult && (
            <div className="p-3 bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534] space-y-2">
              <p>
                {lastWaPdfResult.mode === 'shared_pdf'
                  ? `Shared PDF "${lastWaPdfResult.fileName}" for +${lastWaPdfResult.targetPhone}.`
                  : lastWaPdfResult.pdfUrl
                    ? `PDF "${lastWaPdfResult.fileName}" ready for +${lastWaPdfResult.targetPhone} with direct mobile link.`
                    : `PDF "${lastWaPdfResult.fileName}" downloaded for +${lastWaPdfResult.targetPhone}.`}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <a
                  href={lastWaPdfResult.waChatUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#166534] text-white font-medium"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Open WhatsApp (+{lastWaPdfResult.targetPhone})
                </a>
                <a
                  href={lastWaPdfResult.smsUrl}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#166534] text-[#166534] font-medium"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Send via SMS
                </a>
                {lastWaPdfResult.pdfUrl && (
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(lastWaPdfResult.pdfUrl!);
                        showToast('Copied direct PDF link.');
                      } catch {
                        showToast(`PDF Link: ${lastWaPdfResult.pdfUrl}`);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#166534] text-[#166534] font-medium"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy PDF Link
                  </button>
                )}
              </div>
            </div>
          )}
          {orders.length === 0 ? (
            <p className="text-sm text-[#57534E]">No customer orders recorded yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-y border-[#E5E0D8] text-[#78716C]">
                    <th className="py-2.5 pr-3 font-medium">Order / Customer</th>
                    <th className="py-2.5 pr-3 font-medium">Method &amp; GST</th>
                    <th className="py-2.5 pr-3 font-medium text-right">Total</th>
                    <th className="py-2.5 pr-3 font-medium">Payment Status</th>
                    <th className="py-2.5 pr-3 font-medium">Courier Status</th>
                    <th className="py-2.5 font-medium text-right">PDF Invoice &amp; WhatsApp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E0D8]">
                  {orders.map((ord) => {
                    const cachedContact = orderContacts[ord.id] || null;
                    const hasGst = ord.gstInr > 0;
                    const busy = sendingPdfOrderId === ord.id;
                    return (
                      <tr key={ord.id}>
                        <td className="py-3 pr-3">
                          <p className="font-mono font-semibold text-[#1C1917]">{ord.orderNumber}</p>
                          <p className="text-[#57534E]">
                            {ord.customerName}
                            {cachedContact?.phone ? ` · ${cachedContact.phone}` : ''}
                            {' · '}
                            {ord.trackingCode}
                          </p>
                        </td>
                        <td className="py-3 pr-3 text-[#57534E]">
                          <p>{formatPaymentMethodLabel(ord.paymentMethod)}</p>
                          <button
                            type="button"
                            onClick={() => void handleToggleOrderGst(ord, !hasGst)}
                            className={`mt-1 inline-flex items-center gap-1 px-2 py-0.5 border text-[11px] font-medium ${
                              hasGst
                                ? 'border-[#8B1E24] bg-[#FAF8F5] text-[#8B1E24]'
                                : 'border-[#E5E0D8] bg-white text-[#57534E]'
                            }`}
                          >
                            {hasGst ? 'GST 5% · Remove' : 'No GST · Add 5%'}
                          </button>
                        </td>
                        <td className="py-3 pr-3 text-right font-mono tabular-nums font-semibold">
                          <p>₹{ord.totalInr.toLocaleString('en-IN')}</p>
                          {(ord.discountInr ?? 0) > 0 && (
                            <p className="text-[10px] font-normal text-[#166534]">
                              {ord.couponCode || 'COUPON'} (-₹{(ord.discountInr ?? 0).toLocaleString('en-IN')})
                            </p>
                          )}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <select
                              value={ord.paymentStatus}
                              onChange={(e) =>
                                void handleUpdateOrder(
                                  ord,
                                  ord.orderStatus,
                                  e.target.value as PaymentStatus
                                )
                              }
                              className="px-2 py-1 border border-[#E5E0D8] bg-white font-mono"
                            >
                              <option value="PENDING">PENDING</option>
                              <option value="PAID">PAID</option>
                              <option value="REFUNDED">REFUNDED</option>
                            </select>
                            {ord.paymentStatus === 'PENDING' && (
                              <button
                                type="button"
                                onClick={() => void handleUpdateOrder(ord, ord.orderStatus, 'PAID')}
                                className="inline-flex items-center gap-1 px-2 py-1 bg-[#F0FDF4] border border-[#BBF7D0] text-[#166534] font-medium whitespace-nowrap"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Confirm Payment
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <select
                            value={ord.orderStatus}
                            onChange={(e) =>
                              void handleUpdateOrder(
                                ord,
                                e.target.value as OrderStatus,
                                ord.paymentStatus
                              )
                            }
                            className="px-2 py-1 border border-[#E5E0D8] bg-white font-mono"
                          >
                            <option value="PLACED">PLACED</option>
                            <option value="PACKED">PACKED</option>
                            <option value="DISPATCHED">DISPATCHED</option>
                            <option value="OUT_FOR_DELIVERY">OUT_FOR_DELIVERY</option>
                            <option value="DELIVERED">DELIVERED</option>
                            <option value="RETURN_REQUESTED">RETURN_REQUESTED</option>
                            <option value="RETURNED">RETURNED</option>
                          </select>
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleSendOrderWhatsAppPdf(ord)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#166534] text-white hover:bg-[#14532D] disabled:opacity-60 whitespace-nowrap"
                            >
                              <MessageCircle className="w-3 h-3" />
                              {busy ? 'PDF...' : 'WhatsApp PDF'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDownloadOrderPdf(ord)}
                              title="Download PDF Invoice"
                              className="inline-flex items-center gap-1 px-2 py-1 border border-[#E5E0D8] hover:border-[#8B1E24] whitespace-nowrap"
                            >
                              <FileDown className="w-3 h-3" />
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => void openOrderInvoice(ord)}
                              className="px-2.5 py-1 border border-[#E5E0D8] hover:border-[#8B1E24] whitespace-nowrap"
                            >
                              View
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          </div>
        </div>
      )}

      {/* Tab: Email Marketing & Automated Scheduling */}
      {currentTab === 'campaigns' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={(e) => void handleCreateCampaign(e, false)}
            className="lg:col-span-5 bg-white border border-[#E5E0D8] p-6 space-y-3"
          >
            <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
              Email Template & Scheduler
            </h2>
            <input
              type="text"
              required
              value={campName}
              onChange={(e) => setCampName(e.target.value)}
              placeholder="Campaign Name (e.g. Makar Sankranti Silks)"
              className="w-full px-3 py-2 border border-[#E5E0D8] text-sm"
            />
            <input
              type="text"
              required
              value={campSubject}
              onChange={(e) => setCampSubject(e.target.value)}
              placeholder="Email Subject Line"
              className="w-full px-3 py-2 border border-[#E5E0D8] text-sm"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={campType}
                onChange={(e) => setCampType(e.target.value as Campaign['templateType'])}
                className="px-3 py-2 border border-[#E5E0D8] text-xs bg-white"
              >
                <option value="FESTIVE_LAUNCH">Festive Drop</option>
                <option value="VIP_LOOM">VIP Loom Preview</option>
                <option value="CART_REMINDER">Cart Recovery</option>
                <option value="ORDER_RECEIPT">Order Receipt</option>
              </select>
              <input
                type="datetime-local"
                value={campSchedule}
                onChange={(e) => setCampSchedule(e.target.value)}
                className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
              />
            </div>
            <textarea
              required
              rows={4}
              value={campBody}
              onChange={(e) => setCampBody(e.target.value)}
              placeholder="Email template copy..."
              className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
            />
            <div className="flex gap-2">
              <button
                type="submit"
                className="flex-1 py-2.5 border border-[#8B1E24] text-[#8B1E24] text-xs font-medium"
              >
                Schedule Campaign
              </button>
              <button
                type="button"
                onClick={(e) => void handleCreateCampaign(e, true)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 bg-[#8B1E24] text-white text-xs font-medium"
              >
                <Send className="w-3.5 h-3.5" />
                Send Now
              </button>
            </div>
          </form>

          <div className="lg:col-span-7 bg-white border border-[#E5E0D8] p-6 space-y-3">
            <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
              Scheduled & Sent Campaigns ({campaigns.length})
            </h2>
            <div className="divide-y divide-[#E5E0D8]">
              {campaigns.map((c) => (
                <div key={c.id} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-[#1C1917]">{c.name}</p>
                    <p className="text-xs text-[#57534E]">{c.subject}</p>
                    <p className="text-[11px] font-mono text-[#78716C] mt-1">
                      {c.templateType} · {c.status} · {c.scheduledAt || 'Immediate'}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-[#8B1E24] tabular-nums">
                    {c.recipientCount || 0} recipients
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Tab: Logo Add/Remove, Store Configuration & Live App Links */}
      {currentTab === 'branding' && (
        <div className="space-y-6">
          <LiveAppLinksPanel
            storeSettings={storeSettings}
            onLaunchErp={() => setActiveTab('billing')}
            onLaunchErpModule={(mod) => setActiveTab(mod)}
            onLaunchMobileCustomer={onSwitchToCustomerApp}
            onOpenCustomerDownloadPreview={onOpenCustomerDownloadModal}
            onNotify={showToast}
          />
          <GoogleSearchAndMapsCard
            storeSettings={storeSettings}
            onNotify={showToast}
          />
          <form
            onSubmit={(e) => void handleSaveBranding(e, false)}
            className="bg-white border border-[#E5E0D8] p-6 space-y-5 max-w-3xl"
          >
          <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
            Logo Add / Remove &amp; Boutique Settings
          </h2>

          <div className="p-4 border border-[#E5E0D8] bg-[#FAF8F5] flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              {logoUrl ? (
                <img
                  src={logoUrl}
                  alt="Store Logo Preview"
                  referrerPolicy="no-referrer"
                  className="h-14 w-14 object-contain bg-white border border-[#E5E0D8] p-1"
                />
              ) : (
                <div className="h-14 w-14 bg-[#8B1E24] text-white flex items-center justify-center font-display text-lg font-bold">
                  SK
                </div>
              )}
              <div>
                <p className="text-xs font-medium text-[#1C1917]">Store Logo Operation</p>
                <p className="text-[11px] text-[#78716C]">
                  Upload PNG/JPEG/WebP/SVG (up to 2 MB) — auto-optimized for storefront &amp; PDF invoices.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-[#E5E0D8] text-xs font-medium cursor-pointer hover:border-[#8B1E24]">
                <ImagePlus className="w-3.5 h-3.5 text-[#8B1E24]" />
                Add / Change Logo
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleLogoFileUpload}
                  className="hidden"
                />
              </label>
              {logoUrl && (
                <button
                  type="button"
                  onClick={(e) => void handleSaveBranding(e, true)}
                  className="px-3 py-2 border border-[#E5E0D8] text-xs text-[#B91C1C]"
                >
                  Remove Logo
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-[#57534E] mb-1">Store Name</label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full px-3 py-2 border border-[#E5E0D8] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs text-[#57534E] mb-1">Contact Phone</label>
              <input
                type="text"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 border border-[#E5E0D8] text-sm font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#57534E] mb-1">Boutique Address</label>
            <input
              type="text"
              required
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 border border-[#E5E0D8] text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-[#57534E] mb-1">Merchant UPI ID (INR)</label>
              <input
                type="text"
                required
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                className="w-full px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-[#57534E] mb-1">Instagram Handle</label>
              <input
                type="text"
                value={instagramHandle}
                onChange={(e) => setInstagramHandle(e.target.value)}
                className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-[#57534E] mb-1">WhatsApp Number</label>
              <input
                type="text"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                className="w-full px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#57534E] mb-1">Tagline</label>
            <input
              type="text"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              className="w-full px-3 py-2 border border-[#E5E0D8] text-sm"
            />
          </div>

          <div>
            <label className="block text-xs text-[#57534E] mb-1">Return &amp; Exchange Policy</label>
            <textarea
              rows={3}
              value={returnPolicy}
              onChange={(e) => setReturnPolicy(e.target.value)}
              className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
            />
          </div>

          <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D8] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-[#1C1917]">
                Default Invoice GST Setting (5% Handloom GST)
              </p>
              <p className="text-[11px] text-[#57534E]">
                Choose whether GST is added or removed by default at checkout. You can still toggle GST on any invoice.
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setDefaultGstEnabled(true);
                  saveDefaultGstEnabled(true);
                }}
                className={`px-3 py-1.5 border text-xs font-medium ${
                  defaultGstEnabled
                    ? 'border-[#8B1E24] bg-white text-[#8B1E24]'
                    : 'border-[#E5E0D8] text-[#57534E]'
                }`}
              >
                Add GST (5%)
              </button>
              <button
                type="button"
                onClick={() => {
                  setDefaultGstEnabled(false);
                  saveDefaultGstEnabled(false);
                }}
                className={`px-3 py-1.5 border text-xs font-medium ${
                  !defaultGstEnabled
                    ? 'border-[#166534] bg-white text-[#166534]'
                    : 'border-[#E5E0D8] text-[#57534E]'
                }`}
              >
                No GST (0%)
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="px-6 py-2.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B]"
          >
            Save Store Branding &amp; Settings
          </button>
          </form>
        </div>
      )}

      {/* Edit Existing Product Modal */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={(e) => void handleSaveEditProduct(e)}
            className="w-full max-w-xl bg-white border border-[#E5E0D8] p-6 space-y-3 my-8"
          >
            <div className="flex items-center justify-between border-b border-[#E5E0D8] pb-3">
              <h3 className="font-display text-2xl font-semibold text-[#1C1917]">
                Edit Inventory Item
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                aria-label="Close edit product modal"
                className="p-1 text-[#57534E] hover:text-[#1C1917]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={editForm.sku}
                onChange={(e) => setEditForm((f) => ({ ...f, sku: e.target.value }))}
                placeholder="SKU"
                className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
              />
              <input
                type="text"
                required
                value={editForm.barcode}
                onChange={(e) => setEditForm((f) => ({ ...f, barcode: e.target.value }))}
                placeholder="Barcode"
                className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
              />
            </div>

            <input
              type="text"
              required
              value={editForm.name}
              onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Product Name"
              className="w-full px-3 py-2 border border-[#E5E0D8] text-sm"
            />

            <div className="grid grid-cols-3 gap-2.5">
              <select
                value={editForm.category}
                onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value }))}
                className="px-3 py-2 border border-[#E5E0D8] text-xs bg-white"
              >
                {(availableCatalogs.includes(editForm.category)
                  ? availableCatalogs
                  : [...availableCatalogs, editForm.category].filter(Boolean)
                ).map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={editForm.weave}
                onChange={(e) => setEditForm((f) => ({ ...f, weave: e.target.value }))}
                placeholder="Style / Weave"
                className="px-3 py-2 border border-[#E5E0D8] text-xs"
              />
              <input
                type="text"
                value={editForm.fabric}
                onChange={(e) => setEditForm((f) => ({ ...f, fabric: e.target.value }))}
                placeholder="Fabric"
                className="px-3 py-2 border border-[#E5E0D8] text-xs"
              />
            </div>

            {/* Edit Multi-Colors */}
            <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D8] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#1C1917]">
                  Colors ({editForm.colors.length})
                </span>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={editCustomColor}
                    onChange={(e) => setEditCustomColor(e.target.value)}
                    placeholder="Add color..."
                    className="w-28 px-2 py-0.5 bg-white border border-[#E5E0D8] text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const c = editCustomColor.trim();
                      if (c && !editForm.colors.includes(c) && editForm.colors.length < 12) {
                        setEditForm((f) => ({ ...f, colors: [...f.colors, c] }));
                        setEditCustomColor('');
                      }
                    }}
                    className="px-2 py-0.5 bg-white border border-[#E5E0D8] text-[11px]"
                  >
                    + Add
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {Array.from(new Set([...QUICK_COLORS, ...editForm.colors])).map((c) => {
                  const selected = editForm.colors.includes(c);
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() =>
                        setEditForm((f) => ({
                          ...f,
                          colors: selected
                            ? f.colors.filter((x) => x !== c)
                            : [...f.colors, c].slice(0, 12),
                        }))
                      }
                      className={`px-2 py-0.5 text-[10px] border ${
                        selected
                          ? 'border-[#8B1E24] bg-white text-[#8B1E24] font-medium'
                          : 'border-[#E5E0D8] text-[#78716C]'
                      }`}
                    >
                      {selected ? `✓ ${c}` : c}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Edit Multi-Sizes */}
            <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D8] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#1C1917]">
                  Sizes ({editForm.sizes.length})
                </span>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={editCustomSize}
                    onChange={(e) => setEditCustomSize(e.target.value)}
                    placeholder="Add size..."
                    className="w-28 px-2 py-0.5 bg-white border border-[#E5E0D8] text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const s = editCustomSize.trim();
                      if (s && !editForm.sizes.includes(s) && editForm.sizes.length < 12) {
                        setEditForm((f) => ({ ...f, sizes: [...f.sizes, s] }));
                        setEditCustomSize('');
                      }
                    }}
                    className="px-2 py-0.5 bg-white border border-[#E5E0D8] text-[11px]"
                  >
                    + Add
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-1">
                {Array.from(
                  new Set([
                    ...(CATEGORY_PRESET_DEFAULTS[editForm.category]?.quickSizes || []),
                    ...editForm.sizes,
                  ])
                ).map((sz) => {
                  const selected = editForm.sizes.includes(sz);
                  return (
                    <button
                      key={sz}
                      type="button"
                      onClick={() =>
                        setEditForm((f) => ({
                          ...f,
                          sizes: selected
                            ? f.sizes.filter((x) => x !== sz)
                            : [...f.sizes, sz].slice(0, 12),
                        }))
                      }
                      className={`px-2 py-0.5 text-[10px] border ${
                        selected
                          ? 'border-[#8B1E24] bg-white text-[#8B1E24] font-medium'
                          : 'border-[#E5E0D8] text-[#78716C]'
                      }`}
                    >
                      {selected ? `✓ ${sz}` : sz}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <input
                type="number"
                required
                min={1}
                value={editForm.priceInr}
                onChange={(e) => setEditForm((f) => ({ ...f, priceInr: e.target.value }))}
                placeholder="Price ₹"
                className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
              />
              <input
                type="number"
                min={1}
                value={editForm.mrpInr}
                onChange={(e) => setEditForm((f) => ({ ...f, mrpInr: e.target.value }))}
                placeholder="MRP ₹"
                className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
              />
              <input
                type="number"
                required
                min={0}
                value={editForm.stock}
                onChange={(e) => setEditForm((f) => ({ ...f, stock: e.target.value }))}
                placeholder="Stock"
                className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
              />
            </div>

            {/* Edit Multiple Catalogue Photos */}
            <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D8] space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#1C1917]">
                  Catalogue Images ({editForm.galleryImages.length}/6)
                </span>
                <label className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#E5E0D8] text-[11px] cursor-pointer hover:border-[#8B1E24]">
                  <ImagePlus className="w-3.5 h-3.5 text-[#8B1E24]" />
                  Upload Photos
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                      const files = e.target.files;
                      if (files && files.length > 0) {
                        void processMultipleProductFiles(
                          files,
                          editForm.galleryImages,
                          (merged) => setEditForm((f) => ({ ...f, galleryImages: merged }))
                        );
                      }
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
              {editForm.galleryImages.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {editForm.galleryImages.map((imgUrl, idx) => (
                    <div key={`${idx}_${imgUrl.slice(0, 20)}`} className="relative">
                      <img
                        src={imgUrl}
                        alt={`Edit preview ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className={`w-12 h-12 object-cover border bg-white ${
                          idx === 0 ? 'border-[#8B1E24] ring-1 ring-[#8B1E24]' : 'border-[#E5E0D8]'
                        }`}
                      />
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditForm((f) => ({
                              ...f,
                              galleryImages: [
                                imgUrl,
                                ...f.galleryImages.filter((_, i) => i !== idx),
                              ],
                            }))
                          }
                          className="absolute bottom-0 left-0 bg-black/70 text-white text-[9px] px-1"
                        >
                          Cover
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setEditForm((f) => ({
                            ...f,
                            galleryImages: f.galleryImages.filter((_, i) => i !== idx),
                          }))
                        }
                        className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-[#1C1917] text-white text-[10px] flex items-center justify-center"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={editImageUrlInput}
                  onChange={(e) => setEditImageUrlInput(e.target.value)}
                  placeholder="Or paste image URL..."
                  className="flex-1 px-2.5 py-1.5 bg-white border border-[#E5E0D8] text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const u = editImageUrlInput.trim();
                    if (u && editForm.galleryImages.length < 6) {
                      setEditForm((f) => ({ ...f, galleryImages: [...f.galleryImages, u] }));
                      setEditImageUrlInput('');
                    }
                  }}
                  className="px-3 py-1.5 bg-white border border-[#E5E0D8] text-xs font-medium hover:border-[#8B1E24]"
                >
                  + URL
                </button>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={editForm.videoUrl.startsWith('data:') ? '(Uploaded Video File)' : editForm.videoUrl}
                onChange={(e) => setEditForm((f) => ({ ...f, videoUrl: e.target.value }))}
                placeholder="Video URL (MP4/WebM optional)"
                className="flex-1 px-3 py-2 border border-[#E5E0D8] text-xs"
              />
              <label className="inline-flex items-center gap-1 px-3 py-2 border border-[#E5E0D8] text-xs cursor-pointer hover:border-[#8B1E24]">
                <Film className="w-3.5 h-3.5 text-[#8B1E24]" />
                Video
                <input
                  type="file"
                  accept="video/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      readMediaFile(file, 220_000, 'product video', (url) =>
                        setEditForm((f) => ({ ...f, videoUrl: url }))
                      );
                    }
                  }}
                  className="hidden"
                />
              </label>
            </div>

            <textarea
              rows={2}
              value={editForm.description}
              onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Description"
              className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
            />

            <label className="inline-flex items-center gap-2 text-xs text-[#1C1917]">
              <input
                type="checkbox"
                checked={editForm.active}
                onChange={(e) => setEditForm((f) => ({ ...f, active: e.target.checked }))}
              />
              Visible on live customer storefront
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E0D8]">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="px-4 py-2 border border-[#E5E0D8] text-xs text-[#57534E]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B]"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {showScanner && (
        <BarcodeScannerModal
          title="Assign Product Barcode / SKU"
          subtitle="Scan an existing manufacturer barcode or type a custom barcode to assign to this product."
          submitLabel="Use Barcode"
          onDetected={(code) => {
            setShowScanner(false);
            setNewBarcode(code);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}

      {showPosVerifyScanner && (
        <BarcodeScannerModal
          title="Verify Product Barcode for Billing"
          subtitle="Scan printed sticker with camera or handheld barcode gun to verify item & add to customer bill."
          submitLabel="Verify Product"
          onDetected={(rawCode) => {
            setShowPosVerifyScanner(false);
            const norm = rawCode.trim().toLowerCase();
            const match = products.find(
              (p) =>
                (p.barcode || '').trim().toLowerCase() === norm ||
                p.sku.trim().toLowerCase() === norm
            );
            setVerifiedScanResult({ code: rawCode.trim(), product: match || null });
            if (activeTab !== 'inventory') {
              setActiveTab('inventory');
            }
          }}
          onClose={() => setShowPosVerifyScanner(false)}
        />
      )}

      <BarcodePrintModal
        open={Boolean(barcodePrintProducts && barcodePrintProducts.length > 0)}
        products={barcodePrintProducts || []}
        storeSettings={storeSettings}
        title={barcodePrintTitle}
        onClose={() => setBarcodePrintProducts(null)}
      />

      {invoiceOrder && (
        <InvoiceModal
          order={invoiceOrder}
          contact={invoiceContact}
          storeSettings={storeSettings}
          onConfirmPayment={
            invoiceOrder.paymentStatus === 'PENDING'
              ? async (utr) => {
                  try {
                    await updateDoc(doc(db, 'orders', invoiceOrder.id), {
                      paymentStatus: 'PAID',
                      ...(utr ? { utrRef: utr.slice(0, 80) } : {}),
                      updatedAt: serverTimestamp(),
                    });
                    setInvoiceOrder((prev) =>
                      prev
                        ? {
                            ...prev,
                            paymentStatus: 'PAID',
                            ...(utr ? { utrRef: utr.slice(0, 80) } : {}),
                          }
                        : null
                    );
                    showToast(`Payment confirmed for ${invoiceOrder.invoiceNumber}. Sales updated.`);
                  } catch (err) {
                    handleFirestoreError(err, OperationType.UPDATE, `orders/${invoiceOrder.id}`);
                  }
                }
              : undefined
          }
          onSaveCustomerPhone={async (nextPhone) => {
            await saveOrderCustomerPhone(invoiceOrder, nextPhone);
          }}
          onToggleGst={async (enableGst) => {
            await handleToggleOrderGst(invoiceOrder, enableGst);
          }}
          onClose={() => setInvoiceOrder(null)}
        />
      )}
      <ErpBillingDialogModal
        open={billingDialogOpen}
        initialTab={billingDialogTab}
        user={user}
        isFullAdmin={isFullAdmin}
        products={products}
        orders={orders}
        storeSettings={storeSettings}
        pincodeRules={pincodeRules}
        onClose={() => setBillingDialogOpen(false)}
        onNotify={showToast}
      />
        </div>
      </div>
      </div>
    </div>
  );
};
