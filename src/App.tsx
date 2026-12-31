import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocFromCache,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import {
  Bell,
  Laptop,
  LogIn,
  MessageSquare,
  PackageCheck,
  QrCode,
  ShoppingBag,
  Smartphone,
  Star,
  Store,
  User as UserIcon,
} from 'lucide-react';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  auth,
  db,
  handleFirestoreError,
  isFirestoreOfflineError,
  OperationType,
} from './lib/firebase';
import {
  DEFAULT_CAMPAIGN_TEMPLATES,
  DEFAULT_STORE_PAGES,
  DEFAULT_STORE_SETTINGS,
  INITIAL_SEED_PRODUCTS,
} from './data/storeDefaults';
import type {
  AppSection,
  AppWorkspaceMode,
  Campaign,
  CartItem,
  CustomerFeedback,
  Order,
  PincodeDeliveryRule,
  Product,
  StoreNotification,
  StorePage,
  StoreSettings,
  UserPrivateInfo,
  UserProfile,
} from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StorefrontView } from './components/StorefrontView';
import { CartCheckoutDrawer } from './components/CartCheckoutDrawer';
import { LiveTrackingView } from './components/LiveTrackingView';
import { CustomerFeedbackView } from './components/CustomerFeedbackView';
import { AccountView } from './components/AccountView';
import { AdminDashboardView, type AdminTab } from './components/AdminDashboardView';
import { CustomerAlertsModal } from './components/CustomerAlertsModal';
import { CustomerAppDownloadModal } from './components/CustomerAppDownloadModal';
import { SupportChatView } from './components/SupportChatView';
import {
  OfflineIndicator,
  PushNotificationToggle,
  PWAInstallButton,
} from './components/PWAAndOfflineControls';
import { SafetyRightsModal, type SafetyRightsTab } from './components/SafetyRightsModal';
import { MultiUserAuthModal, type AuthModalTab } from './components/MultiUserAuthModal';
import { syncSectionSeo } from './utils/seo';

const CART_STORAGE_KEY = 'sarika_cart_v1';
const PRODUCTS_CACHE_KEY = 'sarika_products_cache_v1';
const COUPON_STORAGE_KEY = 'sarika_coupon_v1';

const VALID_ADMIN_MODULES: ReadonlySet<AdminTab> = new Set([
  'analytics',
  'billing',
  'inventory',
  'catalogs',
  'orders',
  'courier',
  'notifications',
  'feedback',
  'rights',
  'campaigns',
  'prosuite',
  'branding',
]);

function readInitialWorkspaceFromUrl(): {
  mode: AppWorkspaceMode;
  section: AppSection;
  initialAdminModule?: AdminTab;
  openDownloadModal: boolean;
  qrLoginPassId?: string;
} {
  if (typeof window === 'undefined') {
    return { mode: 'customer', section: 'storefront', openDownloadModal: false };
  }
  const params = new URLSearchParams(window.location.search);
  const appParam = params.get('app');
  const tabParam = params.get('tab');
  const moduleParam = params.get('module');
  const installParam = params.get('install') === '1';
  const loginParam = params.get('login');
  const passParam = params.get('pass')?.trim();
  const qrLoginPassId =
    loginParam === 'qr' && passParam && /^[a-zA-Z0-9_-]{1,128}$/.test(passParam)
      ? passParam
      : undefined;

  const initialAdminModule =
    moduleParam && VALID_ADMIN_MODULES.has(moduleParam as AdminTab)
      ? (moduleParam as AdminTab)
      : undefined;

  if (appParam === 'erp') {
    return {
      mode: 'erp',
      section: 'admin',
      initialAdminModule,
      openDownloadModal: false,
      qrLoginPassId,
    };
  }
  if (
    tabParam === 'tracking' ||
    tabParam === 'feedback' ||
    tabParam === 'account' ||
    tabParam === 'support'
  ) {
    return {
      mode: 'customer',
      section: tabParam,
      openDownloadModal: installParam,
      qrLoginPassId,
    };
  }
  return {
    mode: 'customer',
    section: 'storefront',
    openDownloadModal: installParam,
    qrLoginPassId,
  };
}

function readCachedCart(): CartItem[] {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CartItem[]) : [];
  } catch {
    return [];
  }
}

function readCachedProducts(): Product[] {
  try {
    const raw = localStorage.getItem(PRODUCTS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Product[];
      if (parsed.length > 0) return parsed;
    }
  } catch {
    // fallback below
  }
  return INITIAL_SEED_PRODUCTS.map((p) => ({ ...p }));
}

function AppContent() {
  const initialRoute = readInitialWorkspaceFromUrl();
  const [workspaceMode, setWorkspaceMode] = useState<AppWorkspaceMode>(initialRoute.mode);
  const [section, setSection] = useState<AppSection>(initialRoute.section);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  // Auth & RBAC state
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [privateInfo, setPrivateInfo] = useState<UserPrivateInfo | null>(null);
  const [twoFactorToken, setTwoFactorToken] = useState<string | null>(null);

  // Data state
  const [storeSettings, setStoreSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [products, setProducts] = useState<Product[]>(readCachedProducts);
  const [productsLoading, setProductsLoading] = useState(true);
  const [orders, setOrders] = useState<Order[]>([]);
  const [feedbackList, setFeedbackList] = useState<CustomerFeedback[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>(
    DEFAULT_CAMPAIGN_TEMPLATES.map((c) => ({ ...c }))
  );

  // Cart & UI state
  const [cart, setCart] = useState<CartItem[]>(readCachedCart);
  const [appliedCouponCode, setAppliedCouponCode] = useState<string>(() => {
    try {
      return localStorage.getItem(COUPON_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [trackingCodeFocus, setTrackingCodeFocus] = useState<string | undefined>(undefined);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [safetyModalOpen, setSafetyModalOpen] = useState(false);
  const [safetyModalTab, setSafetyModalTab] = useState<SafetyRightsTab>('rights');
  const [downloadModalOpen, setDownloadModalOpen] = useState(initialRoute.openDownloadModal);
  const [storeNotifications, setStoreNotifications] = useState<StoreNotification[]>([]);
  const [storePages, setStorePages] = useState<StorePage[]>(() =>
    DEFAULT_STORE_PAGES.map((p) => ({ ...p }))
  );
  const [staffCount, setStaffCount] = useState(1);
  const [pincodeRules, setPincodeRules] = useState<PincodeDeliveryRule[]>([]);
  const [alertsModalOpen, setAlertsModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(Boolean(initialRoute.qrLoginPassId));
  const [authModalTab, setAuthModalTab] = useState<AuthModalTab>(
    initialRoute.qrLoginPassId ? 'qr' : 'email'
  );
  const [authQrPassId, setAuthQrPassId] = useState<string | undefined>(
    initialRoute.qrLoginPassId
  );

  const isFullAdmin =
    Boolean(user?.emailVerified) &&
    (profile?.role === 'admin' || user?.email === ADMIN_BOOTSTRAP_EMAIL);
  const isErpOperator =
    isFullAdmin || (Boolean(user?.emailVerified) && profile?.role === 'staff');

  const navigateSection = (nextSection: AppSection) => {
    if (nextSection === 'admin' && !isErpOperator) {
      setSection('storefront');
      setWorkspaceMode('customer');
      return;
    }
    setSection(nextSection);
    setWorkspaceMode(nextSection === 'admin' ? 'erp' : 'customer');
  };

  // Ensure signed-in customers never stay on the admin panel even if they opened ?app=erp
  useEffect(() => {
    if (
      authReady &&
      user &&
      profile &&
      !isErpOperator &&
      (section === 'admin' || workspaceMode === 'erp')
    ) {
      setSection('storefront');
      setWorkspaceMode('customer');
    }
  }, [authReady, user, profile, isErpOperator, section, workspaceMode]);

  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (workspaceMode === 'erp' || section === 'admin') {
        url.searchParams.set('app', 'erp');
        url.searchParams.delete('tab');
        url.searchParams.delete('install');
      } else {
        url.searchParams.set('app', 'mobile');
        url.searchParams.delete('module');
        if (section === 'storefront') {
          url.searchParams.delete('tab');
        } else {
          url.searchParams.set('tab', section);
        }
        if (downloadModalOpen) {
          url.searchParams.set('install', '1');
        } else {
          url.searchParams.delete('install');
        }
      }
      window.history.replaceState(null, '', url.toString());
    } catch {
      // ignore history errors
    }
    syncSectionSeo(section);
  }, [workspaceMode, section, downloadModalOpen]);

  const openSafetyRights = (tab: SafetyRightsTab = 'rights') => {
    setSafetyModalTab(tab);
    setSafetyModalOpen(true);
  };

  const showToast = (msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg(null), 3200);
  };

  useEffect(() => {
    const handler = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handler);
    return () => window.removeEventListener('gmp-quota-exceeded', handler);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // ignore storage full
    }
  }, [cart]);

  useEffect(() => {
    try {
      if (appliedCouponCode) {
        localStorage.setItem(COUPON_STORAGE_KEY, appliedCouponCode);
      } else {
        localStorage.removeItem(COUPON_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }, [appliedCouponCode]);

  // Auth listener & profile hydration
  useEffect(() => {
    let cleanupOnlineSync: (() => void) | null = null;

    const hydrateUserProfile = async (nextUser: User) => {
      const profileRef = doc(db, 'users', nextUser.uid);
      const isBootstrapAdmin =
        nextUser.email === ADMIN_BOOTSTRAP_EMAIL && nextUser.emailVerified;

      // Firestore rules require verified emails before creating/updating profile docs
      if (!nextUser.emailVerified) {
        setProfile({
          uid: nextUser.uid,
          displayName: (nextUser.displayName || nextUser.email?.split('@')[0] || 'Customer').slice(
            0,
            100
          ),
          role: 'customer',
          twoFactorEnabled: false,
          loyaltyPoints: 0,
        });
        return;
      }

      try {
        const profileSnap = await getDoc(profileRef);
        if (!profileSnap.exists()) {
          const initialProfile = {
            uid: nextUser.uid,
            displayName: (nextUser.displayName || 'Customer').slice(0, 100),
            role: 'customer' as const,
            twoFactorEnabled: false,
            loyaltyPoints: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(profileRef, initialProfile);
          setProfile({
            ...initialProfile,
            role: isBootstrapAdmin ? 'admin' : 'customer',
          });
        } else {
          const existing = profileSnap.data() as UserProfile;
          setProfile({
            ...existing,
            role: isBootstrapAdmin ? 'admin' : existing.role,
          });
        }

        const privSnap = await getDoc(doc(db, 'users', nextUser.uid, 'private', 'info'));
        if (privSnap.exists()) {
          setPrivateInfo(privSnap.data() as UserPrivateInfo);
        } else {
          await setDoc(doc(db, 'users', nextUser.uid, 'private', 'info'), {
            uid: nextUser.uid,
            email: (nextUser.email || '').slice(0, 160),
            city: 'Satna',
            state: 'Madhya Pradesh',
            pincode: '485001',
            updatedAt: serverTimestamp(),
          });
        }
      } catch (err) {
        if (isFirestoreOfflineError(err)) {
          try {
            const cachedSnap = await getDocFromCache(profileRef);
            if (cachedSnap.exists()) {
              const cached = cachedSnap.data() as UserProfile;
              setProfile({
                ...cached,
                role: isBootstrapAdmin ? 'admin' : cached.role,
              });
            } else {
              setProfile({
                uid: nextUser.uid,
                displayName: (nextUser.displayName || 'Customer').slice(0, 100),
                role: isBootstrapAdmin ? 'admin' : 'customer',
                twoFactorEnabled: false,
                loyaltyPoints: 0,
              });
            }
          } catch {
            setProfile({
              uid: nextUser.uid,
              displayName: (nextUser.displayName || 'Customer').slice(0, 100),
              role: isBootstrapAdmin ? 'admin' : 'customer',
              twoFactorEnabled: false,
              loyaltyPoints: 0,
            });
          }

          if (typeof window !== 'undefined' && !cleanupOnlineSync) {
            const onReconnect = () => {
              if (cleanupOnlineSync) {
                cleanupOnlineSync();
                cleanupOnlineSync = null;
              }
              void hydrateUserProfile(nextUser);
            };
            window.addEventListener('online', onReconnect, { once: true });
            const timer = window.setTimeout(onReconnect, 4000);
            cleanupOnlineSync = () => {
              window.removeEventListener('online', onReconnect);
              window.clearTimeout(timer);
            };
          }
          return;
        }
        handleFirestoreError(err, OperationType.GET, `users/${nextUser.uid}`);
      }
    };

    const unsub = onAuthStateChanged(auth, (nextUser) => {
      if (cleanupOnlineSync) {
        cleanupOnlineSync();
        cleanupOnlineSync = null;
      }
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setPrivateInfo(null);
        setOrders([]);
        setTwoFactorToken(null);
        return;
      }
      void hydrateUserProfile(nextUser);
    });

    return () => {
      if (cleanupOnlineSync) {
        cleanupOnlineSync();
      }
      unsub();
    };
  }, []);

  // Store Settings live listener (public read)
  useEffect(() => {
    const unsub = onSnapshot(
      doc(db, 'storeSettings', 'main'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as StoreSettings;
          setStoreSettings({
            ...DEFAULT_STORE_SETTINGS,
            ...data,
            logoUrl: data.logoUrl || DEFAULT_STORE_SETTINGS.logoUrl,
          });
        }
      },
      () => {
        // Use defaults silently if not created yet
      }
    );
    return unsub;
  }, []);

  // Store Push Notifications live listener (public non-PII feed)
  useEffect(() => {
    let isFirstSnapshot = true;
    const seenIds = new Set<string>();
    const q = query(
      collection(db, 'notifications'),
      orderBy('createdAt', 'desc'),
      limit(15)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const loaded = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<StoreNotification, 'id'>),
        }));
        if (!isFirstSnapshot) {
          loaded.forEach((n) => {
            if (!seenIds.has(n.id)) {
              if (
                typeof window !== 'undefined' &&
                'Notification' in window &&
                Notification.permission === 'granted'
              ) {
                try {
                  new Notification(n.title, {
                    body: n.message,
                    icon: '/pwa-192x192.png',
                  });
                } catch {
                  // ignore
                }
              }
            }
          });
        }
        loaded.forEach((n) => seenIds.add(n.id));
        isFirstSnapshot = false;
        setStoreNotifications(loaded);
      },
      () => {
        // Ignore offline/initial empty state
      }
    );
    return unsub;
  }, []);

  // Store Pages & Blogs live listener (public reads only published; ERP reads all)
  useEffect(() => {
    const q = isErpOperator
      ? query(collection(db, 'storePages'), limit(30))
      : query(
          collection(db, 'storePages'),
          where('published', '==', true),
          limit(30)
        );
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          setStorePages(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<StorePage, 'id'>),
            }))
          );
        }
      },
      () => {
        // Keep bundled starter pages visible if offline or empty
      }
    );
    return unsub;
  }, [isErpOperator]);

  // Pincode-wise Delivery Rules live listener (public read)
  useEffect(() => {
    const q = query(collection(db, 'pincodeDeliveryRules'), limit(50));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setPincodeRules(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<PincodeDeliveryRule, 'id'>),
          }))
        );
      },
      () => {
        // Fallback to built-in Satna/MP/India rules if offline or empty
      }
    );
    return unsub;
  }, []);

  // Staff count listener for full admins (up to 25 staff capacity display)
  useEffect(() => {
    if (!authReady || !isFullAdmin) return;
    const unsub = onSnapshot(
      query(collection(db, 'admins'), limit(25)),
      (snap) => setStaffCount(Math.max(1, snap.size)),
      () => {
        // ignore
      }
    );
    return unsub;
  }, [authReady, isFullAdmin]);

  // Products catalog live listener (public read + offline cache)
  useEffect(() => {
    const q = query(collection(db, 'products'), limit(60));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setProductsLoading(false);
        if (!snap.empty) {
          const loaded = snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<Product, 'id'>),
          }));
          setProducts(loaded);
          try {
            localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(loaded));
          } catch {
            // ignore
          }
        }
      },
      () => {
        setProductsLoading(false);
      }
    );
    return unsub;
  }, []);

  // Customer Feedback live listener (public read)
  useEffect(() => {
    const q = query(collection(db, 'feedback'), orderBy('createdAt', 'desc'), limit(40));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CustomerFeedback, 'id'>),
        }));
        setFeedbackList(list);
      },
      (error) => {
        if (!isFirestoreOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'feedback');
        }
      }
    );
    return unsub;
  }, []);

  // Orders listener (gated on authReady + user, scoped by role)
  useEffect(() => {
    if (!authReady || !user) return;
    const q = isErpOperator
      ? query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(50))
      : query(
          collection(db, 'orders'),
          where('userId', '==', user.uid),
          orderBy('createdAt', 'desc'),
          limit(30)
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Order, 'id'>),
        }));
        setOrders(list);
      },
      (error) => {
        if (!isFirestoreOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'orders');
        }
      }
    );
    return unsub;
  }, [authReady, user, isErpOperator]);

  // Admin campaigns listener (full admin only per firestore.rules)
  useEffect(() => {
    if (!authReady || !user || !isFullAdmin) return;

    const q = query(collection(db, 'campaigns'), orderBy('updatedAt', 'desc'), limit(30));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (!snap.empty) {
          setCampaigns(
            snap.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<Campaign, 'id'>),
            }))
          );
        }
      },
      (error) => {
        if (!isFirestoreOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'campaigns');
        }
      }
    );
    return unsub;
  }, [authReady, user, isFullAdmin]);

  const handleSignIn = async () => {
    setAuthQrPassId(undefined);
    setAuthModalTab('email');
    setAuthModalOpen(true);
  };

  const handleSignOut = async () => {
    await signOut(auth);
    showToast('Signed out securely.');
  };

  const handleAddToCart = (
    product: Product,
    selectedColor?: string,
    selectedSize?: string
  ) => {
    const chosenColor =
      selectedColor || product.colors?.[0] || product.color || 'Heritage Dye';
    const chosenSize =
      selectedSize || product.sizes?.[0] || product.size || 'Free Size';
    const variantKey = `${product.id}__${chosenColor}__${chosenSize}`;

    setCart((prev) => {
      const idx = prev.findIndex((i) => (i.variantKey || i.productId) === variantKey);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          quantity: Math.min(product.stock, next[idx].quantity + 1),
        };
        return next;
      }
      return [
        ...prev,
        {
          variantKey,
          productId: product.id,
          sku: product.sku,
          name: product.name,
          category: product.category || 'Saree',
          weave: product.weave,
          color: chosenColor,
          size: chosenSize,
          priceInr: product.priceInr,
          quantity: 1,
          imageUrl: product.galleryImages?.[0] || product.imageUrl,
        },
      ];
    });
    showToast(`Added ${product.name} (${chosenColor}, ${chosenSize}) to bag.`);
  };

  const handleUpdateQty = (itemKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          (item.variantKey || item.productId) === itemKey
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveItem = (itemKey: string) => {
    setCart((prev) => prev.filter((item) => (item.variantKey || item.productId) !== itemKey));
  };

  const bagCount = cart.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F5] text-[#1C1917]">
      {/* Google Maps Demo Key Quota Banner */}
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* 3-Zone Top Bar Contract (Compact App Bar on Mobile, Full 3-Zone Nav on Desktop) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-[#EFE3F3] no-print">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-13 md:h-16 flex items-center justify-between gap-3 md:gap-8">
          {/* Zone 1: Brand Wordmark & App Logo */}
          <button
            type="button"
            onClick={() => navigateSection('storefront')}
            className="flex items-center gap-2 font-display text-xl md:text-2xl font-bold tracking-wide text-[#8B1E24] whitespace-nowrap shrink-0"
          >
            <img
              src={storeSettings.logoUrl || '/app-logo.png'}
              alt={storeSettings.storeName || 'SARI-KA'}
              referrerPolicy="no-referrer"
              className="h-8 w-8 md:h-9 md:w-9 rounded-lg md:rounded-none object-cover border border-[#E5E0D8]"
            />
            <span>{storeSettings.storeName || 'SARI-KA'}</span>
          </button>

          {/* Zone 2: Concise Customer Nav Links (Desktop) */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#57534E]">
            {(
              [
                { id: 'storefront', label: 'Collection' },
                { id: 'tracking', label: 'Track Order' },
                { id: 'feedback', label: 'Feedback' },
                { id: 'support', label: 'Support' },
                ...(isErpOperator ? [{ id: 'admin' as const, label: 'ERP Admin' }] : []),
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigateSection(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  section === item.id
                    ? 'border-[#8B1E24] text-[#1C1917]'
                    : 'border-transparent hover:text-[#1C1917]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: Quick Mobile Icons + Primary Bag CTA */}
          <div className="flex items-center gap-1.5 md:gap-0 shrink-0">
            {isErpOperator && (
              <button
                type="button"
                onClick={() =>
                  navigateSection(section === 'admin' ? 'storefront' : 'admin')
                }
                aria-label={section === 'admin' ? 'Open Customer App' : 'Open ERP'}
                className="md:hidden w-9 h-9 rounded-full border border-[#E5E0D8] flex items-center justify-center text-[#1C1917]"
              >
                {section === 'admin' ? (
                  <Smartphone className="w-4 h-4 text-[#8B1E24]" />
                ) : (
                  <Laptop className="w-4 h-4 text-[#1C1917]" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => setDownloadModalOpen(true)}
              aria-label="Open App QR and Download"
              className="md:hidden w-9 h-9 rounded-full border border-[#E5E0D8] flex items-center justify-center text-[#1C1917]"
            >
              <QrCode className="w-4 h-4 text-[#8B1E24]" />
            </button>
            <button
              type="button"
              onClick={() =>
                user ? navigateSection('account') : void handleSignIn()
              }
              aria-label={user ? 'Open Account' : 'Sign In'}
              className="md:hidden w-9 h-9 rounded-full border border-[#E5E0D8] flex items-center justify-center text-[#1C1917]"
            >
              {user ? (
                <UserIcon className="w-4 h-4 text-[#8B1E24]" />
              ) : (
                <LogIn className="w-4 h-4 text-[#8B1E24]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setAlertsModalOpen(true)}
              aria-label="Open store notifications and WhatsApp alerts"
              className="relative w-9 h-9 md:w-10 md:h-10 rounded-full border border-[#E5E0D8] flex items-center justify-center text-[#1C1917] hover:border-[#8B1E24] md:mr-2"
            >
              <Bell className="w-4 h-4 text-[#8B1E24]" />
              {storeNotifications.length > 0 && (
                <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-[#DC2626]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 md:px-4 rounded-full md:rounded-none bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span className="tabular-nums">Bag ({bagCount})</span>
            </button>
          </div>
        </div>
      </header>

      {/* Secondary Workspace Utility Bar (Desktop only — keeps mobile screen clean & focused) */}
      <div className="hidden md:block border-b border-[#E5E0D8] bg-[#FAF8F5] no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[#57534E] flex flex-wrap items-center gap-2">
            <span>
              {isErpOperator && workspaceMode === 'erp'
                ? 'SARI-KA Desktop ERP Suite · Satna (M.P.)'
                : 'Handwoven Sarees · Satna (M.P.) 485001'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">+91 {storeSettings.phone}</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isErpOperator && (
              <div
                role="group"
                aria-label="Workspace Switcher"
                className="inline-flex border border-[#E5E0D8] bg-white"
              >
                <button
                  type="button"
                  onClick={() => navigateSection('storefront')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                    workspaceMode === 'customer'
                      ? 'bg-[#8B1E24] text-white'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  <Smartphone className="w-3 h-3" />
                  Customer App
                </button>
                <button
                  type="button"
                  onClick={() => navigateSection('admin')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap ${
                    workspaceMode === 'erp'
                      ? 'bg-[#1C1917] text-white'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  <Laptop className="w-3 h-3" />
                  Desktop ERP
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => navigateSection('support')}
              className="md:hidden inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#E5E0D8] bg-white text-[11px] font-medium text-[#1C1917] whitespace-nowrap"
            >
              <MessageSquare className="w-3 h-3 text-[#8B1E24]" />
              Support
            </button>

            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setDownloadModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917] hover:border-[#8B1E24] hover:text-[#8B1E24] transition-colors whitespace-nowrap shrink-0"
            >
              <QrCode className="w-3.5 h-3.5 text-[#8B1E24]" />
              App QR &amp; Download
            </button>
            <PushNotificationToggle onNotify={showToast} />
            {user ? (
              <button
                type="button"
                onClick={() => navigateSection('account')}
                className="px-3 py-1.5 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917] hover:border-[#8B1E24] whitespace-nowrap"
              >
                {profile?.displayName || user.displayName || 'Account'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#E5E0D8] bg-white text-xs font-medium text-[#1C1917] hover:border-[#8B1E24] whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5 text-[#8B1E24]" />
                Sign In
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className={`flex-1 ${section !== 'admin' ? 'pb-20 md:pb-8' : 'pb-8'}`}>
        {section === 'storefront' && (
          <StorefrontView
            products={products}
            loading={productsLoading}
            storeSettings={storeSettings}
            storePages={storePages}
            appliedCouponCode={appliedCouponCode}
            onApplyCoupon={(code) => {
              setAppliedCouponCode(code);
              showToast(
                code
                  ? `Coupon ${code} selected for your Bag!`
                  : 'Coupon removed from Bag.'
              );
            }}
            onAddToCart={handleAddToCart}
            onOpenTracking={() => navigateSection('tracking')}
            onOpenSupport={() => navigateSection('support')}
            onOpenSafetyRights={openSafetyRights}
          />
        )}

        {section === 'tracking' && (
          <LiveTrackingView
            storeSettings={storeSettings}
            user={user}
            userOrders={orders}
            initialTrackingCode={trackingCodeFocus}
          />
        )}

        {section === 'feedback' && (
          <CustomerFeedbackView
            user={user}
            profile={profile}
            feedbackList={feedbackList}
            products={products}
            orders={orders}
            isErpOperator={isErpOperator}
            onSignIn={handleSignIn}
            onNotify={showToast}
          />
        )}

        {section === 'account' && (
          <AccountView
            user={user}
            profile={profile}
            privateInfo={privateInfo}
            orders={orders}
            storeSettings={storeSettings}
            twoFactorToken={twoFactorToken}
            onTwoFactorTokenChange={setTwoFactorToken}
            onSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onTrackOrder={(code) => {
              setTrackingCodeFocus(code);
              navigateSection('tracking');
            }}
            onOpenPrivacyPolicy={() => openSafetyRights('privacy')}
          />
        )}

        {section === 'admin' && (
          <AdminDashboardView
            user={user}
            profile={profile}
            products={products}
            orders={orders}
            campaigns={campaigns}
            feedbackList={feedbackList}
            storeSettings={storeSettings}
            storePages={storePages}
            staffCount={staffCount}
            pincodeRules={pincodeRules}
            onSignIn={handleSignIn}
            onAddToBillingBag={(product) => {
              handleAddToCart(product);
              setCartOpen(true);
            }}
            onSwitchToCustomerApp={() => navigateSection('storefront')}
            onOpenCustomerDownloadModal={() => setDownloadModalOpen(true)}
            initialTab={initialRoute.initialAdminModule}
          />
        )}

        {section === 'support' && (
          <SupportChatView
            user={user}
            profile={profile}
            onSignIn={handleSignIn}
          />
        )}
      </main>

      {/* Editorial Footer */}
      <footer
        className={`bg-white border-t border-[#E5E0D8] py-8 mt-12 no-print ${
          section !== 'admin' ? 'mb-14 md:mb-0' : ''
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4 text-xs text-[#57534E]">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div>
              <p className="font-display text-lg font-semibold text-[#1C1917]">
                {storeSettings.storeName}
              </p>
              <p className="mt-0.5">{storeSettings.address}</p>
              <p className="font-mono mt-0.5">
                Contact: +91 {storeSettings.phone} · UPI: {storeSettings.upiId}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <a
                href={`https://wa.me/${storeSettings.whatsappNumber}`}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-[#8B1E24] underline underline-offset-4"
              >
                WhatsApp Boutique
              </a>
              <span aria-hidden="true">·</span>
              <span>Instagram {storeSettings.instagramHandle}</span>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => navigateSection('tracking')}
                className="hover:text-[#8B1E24] underline underline-offset-4"
              >
                Courier Tracking
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => navigateSection('feedback')}
                className="hover:text-[#8B1E24] underline underline-offset-4"
              >
                Customer Feedback
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => setDownloadModalOpen(true)}
                className="hover:text-[#8B1E24] underline underline-offset-4"
              >
                Download Customer App QR
              </button>
              {isErpOperator && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => navigateSection('admin')}
                    className="hover:text-[#8B1E24] underline underline-offset-4"
                  >
                    Desktop ERP
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="pt-4 border-t border-[#E5E0D8] flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#78716C]">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => openSafetyRights('rights')}
                className="hover:text-[#8B1E24] underline underline-offset-4"
              >
                Consumer &amp; Return Rights
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => openSafetyRights('privacy')}
                className="hover:text-[#8B1E24] underline underline-offset-4"
              >
                Privacy &amp; Data Rights
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => openSafetyRights('security')}
                className="hover:text-[#8B1E24] underline underline-offset-4"
              >
                2FA &amp; Payment Safety
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => openSafetyRights('terms')}
                className="hover:text-[#8B1E24] underline underline-offset-4"
              >
                Authenticity &amp; Terms
              </button>
            </div>
            <span>Grievance Officer Desk · Satna (M.P.) 485001</span>
          </div>
        </div>
      </footer>

      {/* Mobile Customer App Fixed Thumb-Zone Bottom Bar (<= 15% viewport height) */}
      {section !== 'admin' && (
        <nav
          aria-label="Mobile Customer Navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 backdrop-blur-md border-t border-[#E5E0D8] grid grid-cols-5 items-center no-print"
        >
          <button
            type="button"
            onClick={() => navigateSection('storefront')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              section === 'storefront' ? 'text-[#8B1E24]' : 'text-[#57534E]'
            }`}
          >
            <Store className="w-4 h-4" />
            <span className="text-[10px] font-medium tracking-tight">Shop</span>
          </button>

          <button
            type="button"
            onClick={() => navigateSection('tracking')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              section === 'tracking' ? 'text-[#8B1E24]' : 'text-[#57534E]'
            }`}
          >
            <PackageCheck className="w-4 h-4" />
            <span className="text-[10px] font-medium tracking-tight">Track</span>
          </button>

          <button
            type="button"
            onClick={() => navigateSection('feedback')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              section === 'feedback' ? 'text-[#8B1E24]' : 'text-[#57534E]'
            }`}
          >
            <Star className="w-4 h-4" />
            <span className="text-[10px] font-medium tracking-tight">Reviews</span>
          </button>

          <button
            type="button"
            onClick={() => navigateSection('account')}
            className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 ${
              section === 'account' ? 'text-[#8B1E24]' : 'text-[#57534E]'
            }`}
          >
            <UserIcon className="w-4 h-4" />
            <span className="text-[10px] font-medium tracking-tight">Account</span>
          </button>

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[#1C1917]"
          >
            <ShoppingBag className="w-4 h-4 text-[#8B1E24]" />
            <span className="text-[10px] font-medium tracking-tight tabular-nums">
              Bag ({bagCount})
            </span>
          </button>
        </nav>
      )}

      <CartCheckoutDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        cart={cart}
        products={products}
        user={user}
        privateInfo={privateInfo}
        storeSettings={storeSettings}
        pincodeRules={pincodeRules}
        isAdmin={isErpOperator}
        appliedCouponCode={appliedCouponCode}
        onApplyCouponCode={setAppliedCouponCode}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onClearCart={() => setCart([])}
        onScanAddProduct={(product) => handleAddToCart(product)}
        onSignIn={handleSignIn}
        onOrderCreated={(order) => {
          setTrackingCodeFocus(order.trackingCode);
          showToast(`Order ${order.orderNumber} updated!`);
        }}
      />

      <SafetyRightsModal
        open={safetyModalOpen}
        initialTab={safetyModalTab}
        storeSettings={storeSettings}
        onClose={() => setSafetyModalOpen(false)}
      />

      <CustomerAppDownloadModal
        open={downloadModalOpen}
        storeSettings={storeSettings}
        onClose={() => setDownloadModalOpen(false)}
        onOpenPrivacyPolicy={() => openSafetyRights('privacy')}
        onNotify={showToast}
      />

      <CustomerAlertsModal
        open={alertsModalOpen}
        onClose={() => setAlertsModalOpen(false)}
        notifications={storeNotifications}
        storeName={storeSettings.storeName || 'SARI-KA'}
      />

      <MultiUserAuthModal
        open={authModalOpen}
        initialTab={authModalTab}
        initialQrPassId={authQrPassId}
        storeName={storeSettings.storeName || 'SARI-KA'}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthQrPassId(undefined);
          try {
            const url = new URL(window.location.href);
            if (url.searchParams.has('login') || url.searchParams.has('pass')) {
              url.searchParams.delete('login');
              url.searchParams.delete('pass');
              window.history.replaceState(null, '', url.toString());
            }
          } catch {
            // ignore
          }
        }}
        onSignedIn={({ method, qrPass }) => {
          showToast(
            method === 'google'
              ? 'Signed in with Google.'
              : 'Signed in with Email & Password.'
          );
          if (qrPass?.workspace === 'erp') {
            setSection('admin');
            setWorkspaceMode('erp');
          }
        }}
      />

      <OfflineIndicator />

      {toastMsg && (
        <div className="fixed bottom-20 md:bottom-5 right-4 md:right-5 z-50 bg-[#1C1917] text-white px-4 py-2.5 text-xs font-medium border border-[#E2B96F]">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
