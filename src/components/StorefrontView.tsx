import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Film,
  Heart,
  Images,
  Lock,
  MapPin,
  Maximize2,
  Phone,
  Scale,
  ScanLine,
  Search,
  Share2,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Truck,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { STORE_CATALOG_CATEGORIES } from '../data/storeDefaults';
import type { Product, StorePage, StoreSettings } from '../types';
import { BarcodeScannerModal, SvgBarcode } from './BarcodeWidget';
import { MobileHomeShowcase } from './MobileHomeShowcase';
import { MobileProFeaturesFlash } from './MobileProFeaturesFlash';
import {
  MobileProductDiscovery,
  type QuickMoodId,
} from './MobileProductDiscovery';
import type { SafetyRightsTab } from './SafetyRightsModal';

interface StorefrontViewProps {
  products: Product[];
  loading: boolean;
  storeSettings: StoreSettings;
  storePages?: StorePage[];
  appliedCouponCode?: string;
  onApplyCoupon?: (code: string) => void;
  onAddToCart: (product: Product, selectedColor?: string, selectedSize?: string) => void;
  onOpenTracking: () => void;
  onOpenSupport: () => void;
  onOpenSafetyRights: (tab?: SafetyRightsTab) => void;
}

const WISHLIST_STORAGE_KEY = 'sarika_wishlist_v1';

function readWishlist(): string[] {
  try {
    const raw = localStorage.getItem(WISHLIST_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

const SafeProductImage: React.FC<{
  src?: string;
  alt: string;
  weave: string;
  className?: string;
}> = ({ src, alt, weave, className = '' }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-[#F2EFE9] to-[#E5DFD5] text-[#8B1E24] p-6 text-center ${className}`}
      >
        <svg className="w-10 h-10 mb-2 opacity-70" viewBox="0 0 48 48" fill="none">
          <path
            d="M24 6C31 14 36 22 36 30C36 36.6 30.6 42 24 42C17.4 42 12 36.6 12 30C12 22 17 14 24 6Z"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path d="M12 30H36" stroke="#B4843E" strokeWidth="1.5" />
        </svg>
        <span className="font-display text-lg font-semibold text-[#1C1917]">{weave}</span>
        <span className="text-xs text-[#78716C] mt-1">{alt}</span>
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

export const StorefrontView: React.FC<StorefrontViewProps> = ({
  products,
  loading,
  storeSettings,
  storePages = [],
  appliedCouponCode = '',
  onApplyCoupon,
  onAddToCart,
  onOpenTracking,
  onOpenSupport,
  onOpenSafetyRights,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [activeWeave, setActiveWeave] = useState<string>('All');
  const [activeMood, setActiveMood] = useState<QuickMoodId>('for-you');
  const [priceRange, setPriceRange] = useState<'all' | 'under10k' | '10k-20k' | '20k+'>('all');
  const [sortBy, setSortBy] = useState<'featured' | 'discount-desc' | 'price-asc' | 'price-desc'>('featured');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [wishlistOnly, setWishlistOnly] = useState(false);
  const [wishlistIds, setWishlistIds] = useState<string[]>(readWishlist);

  // Rich Product Modal State
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [modalGalleryIndex, setModalGalleryIndex] = useState(0);
  const [modalColor, setModalColor] = useState('');
  const [modalSize, setModalSize] = useState('');
  const [modalMediaMode, setModalMediaMode] = useState<'image' | 'video'>('image');
  const [modalDetailsTab, setModalDetailsTab] = useState<'specs' | 'care' | 'rights'>('specs');
  const [imageZoomed, setImageZoomed] = useState(false);
  const [fullscreenProduct, setFullscreenProduct] = useState<Product | null>(null);
  const [fullscreenIndex, setFullscreenIndex] = useState(0);
  const [fullscreenZoomed, setFullscreenZoomed] = useState(false);
  const [touchStartX, setTouchStartX] = useState<number | null>(null);
  const [videoFailed, setVideoFailed] = useState(false);
  const [pincode, setPincode] = useState('485001');
  const [showScanner, setShowScanner] = useState(false);
  const [shareToast, setShareToast] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(wishlistIds));
    } catch {
      // ignore storage full
    }
  }, [wishlistIds]);

  const getProductGallery = (p: Product): string[] => {
    if (p.galleryImages && p.galleryImages.length > 0) {
      return p.galleryImages;
    }
    return p.imageUrl ? [p.imageUrl] : [];
  };

  const getProductColors = (p: Product): string[] => {
    if (p.colors && p.colors.length > 0) return p.colors;
    return p.color ? [p.color] : ['Heritage Dye'];
  };

  const getProductSizes = (p: Product): string[] => {
    if (p.sizes && p.sizes.length > 0) return p.sizes;
    return p.size ? [p.size] : ['Free Size'];
  };

  const openProductModal = (product: Product) => {
    setSelectedProduct(product);
    setModalGalleryIndex(0);
    setModalColor(getProductColors(product)[0]);
    setModalSize(getProductSizes(product)[0]);
    setModalMediaMode('image');
    setModalDetailsTab('specs');
    setImageZoomed(false);
    setVideoFailed(false);
  };

  const openFullscreenViewer = (product: Product, index = 0) => {
    setFullscreenProduct(product);
    setFullscreenIndex(index);
    setFullscreenZoomed(false);
  };

  useEffect(() => {
    if (!fullscreenProduct) return;
    const galleryLen = Math.max(1, getProductGallery(fullscreenProduct).length);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFullscreenProduct(null);
      } else if (e.key === 'ArrowRight' && galleryLen > 1) {
        setFullscreenZoomed(false);
        setFullscreenIndex((prev) => (prev + 1) % galleryLen);
      } else if (e.key === 'ArrowLeft' && galleryLen > 1) {
        setFullscreenZoomed(false);
        setFullscreenIndex((prev) => (prev - 1 + galleryLen) % galleryLen);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fullscreenProduct]);

  const toggleWishlist = (productId: string) => {
    setWishlistIds((prev) =>
      prev.includes(productId)
        ? prev.filter((id) => id !== productId)
        : [...prev, productId]
    );
  };

  const activeProducts = useMemo(
    () => products.filter((p) => p.active),
    [products]
  );

  const managedCatalogs = useMemo<string[]>(() => {
    const list = storeSettings.catalogs?.filter((c) => c && c.trim().length >= 2);
    return list && list.length > 0 ? list : [...STORE_CATALOG_CATEGORIES];
  }, [storeSettings.catalogs]);

  const catalogCategories = useMemo(
    () => Array.from(new Set<string>(['All', ...managedCatalogs])),
    [managedCatalogs]
  );

  const weaves = useMemo(() => {
    const set = new Set<string>(['All']);
    activeProducts
      .filter((p) => activeCategory === 'All' || (p.category || 'Saree') === activeCategory)
      .forEach((p) => set.add(p.weave));
    return Array.from(set);
  }, [activeProducts, activeCategory]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = activeProducts.filter((p) => {
      const prodCat = p.category || 'Saree';
      const matchesCategory = activeCategory === 'All' || prodCat === activeCategory;
      const matchesWeave = activeWeave === 'All' || p.weave === activeWeave;
      const matchesStock = !inStockOnly || p.stock > 0;
      const matchesWishlist = !wishlistOnly || wishlistIds.includes(p.id);
      const matchesPrice =
        priceRange === 'all' ||
        (priceRange === 'under10k' && p.priceInr < 10000) ||
        (priceRange === '10k-20k' && p.priceInr >= 10000 && p.priceInr <= 20000) ||
        (priceRange === '20k+' && p.priceInr > 20000);
      const matchesQuery =
        !q ||
        p.name.toLowerCase().includes(q) ||
        prodCat.toLowerCase().includes(q) ||
        p.weave.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        getProductColors(p).some((c) => c.toLowerCase().includes(q)) ||
        getProductSizes(p).some((s) => s.toLowerCase().includes(q)) ||
        (p.fabric || '').toLowerCase().includes(q) ||
        (p.origin || '').toLowerCase().includes(q);
      return (
        matchesCategory &&
        matchesWeave &&
        matchesStock &&
        matchesWishlist &&
        matchesPrice &&
        matchesQuery
      );
    });

    if (sortBy === 'discount-desc') {
      const pct = (p: Product) =>
        p.mrpInr && p.mrpInr > p.priceInr
          ? (p.mrpInr - p.priceInr) / p.mrpInr
          : 0;
      return [...list].sort((a, b) => pct(b) - pct(a));
    }
    if (sortBy === 'price-asc') {
      return [...list].sort((a, b) => a.priceInr - b.priceInr);
    }
    if (sortBy === 'price-desc') {
      return [...list].sort((a, b) => b.priceInr - a.priceInr);
    }
    return [...list].sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)));
  }, [
    activeProducts,
    activeCategory,
    activeWeave,
    inStockOnly,
    wishlistOnly,
    wishlistIds,
    priceRange,
    searchQuery,
    sortBy,
  ]);

  const deliveryEstimate = useMemo(() => {
    const clean = pincode.replace(/\D/g, '');
    if (clean.length !== 6) {
      return 'Enter a 6-digit Indian pincode to check Satna local or pan-India courier ETA.';
    }
    if (clean.startsWith('485')) {
      return `Satna & Vindhya Local (${clean}): Same-Day Boutique Rider Dispatch · Free Delivery`;
    }
    if (/^4[5-8]/.test(clean)) {
      return `Madhya Pradesh Regional (${clean}): 1–2 Business Days · Free Insured Courier`;
    }
    return `Pan-India Dispatch (${clean}): 3–5 Business Days · Free Insured Air Courier`;
  }, [pincode]);

  const handleBarcodeDetected = (code: string) => {
    setShowScanner(false);
    const match = activeProducts.find(
      (p) => p.barcode === code || p.sku.toLowerCase() === code.toLowerCase()
    );
    if (match) {
      openProductModal(match);
    } else {
      setSearchQuery(code);
    }
  };

  const handleShareProduct = async (product: Product) => {
    const text = `${product.name} (${product.category || 'Saree'} · ${product.weave}) — ₹${product.priceInr.toLocaleString('en-IN')} at ${storeSettings.storeName}, Jaystambh Chowk, Satna.`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: product.name,
          text,
          url: window.location.href,
        });
        return;
      } catch {
        // Fallback to WhatsApp link trigger below
      }
    }
    const waUrl = `https://wa.me/${storeSettings.whatsappNumber}?text=${encodeURIComponent(text)}`;
    const link = document.createElement('a');
    link.href = waUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.click();
    setShareToast('Opened WhatsApp share for ' + product.name);
    window.setTimeout(() => setShareToast(null), 2600);
  };

  const modalGallery = selectedProduct ? getProductGallery(selectedProduct) : [];
  const activeModalImage =
    modalGallery[modalGalleryIndex] || selectedProduct?.imageUrl || '';

  return (
    <div className="space-y-8 pb-16">
      <MobileHomeShowcase
        products={activeProducts}
        storeSettings={storeSettings}
        catalogs={managedCatalogs}
        activeCategory={activeCategory}
        appliedCouponCode={appliedCouponCode}
        onSelectCategory={(cat) => {
          setActiveCategory(cat);
          setActiveWeave('All');
          setPriceRange('all');
        }}
        onSelectWeave={(weave) => {
          setActiveCategory('All');
          setActiveWeave(weave);
        }}
        onFilterUnder10k={() => {
          setActiveCategory('All');
          setActiveWeave('All');
          setPriceRange('under10k');
        }}
        onApplyCoupon={onApplyCoupon}
        onOpenProduct={openProductModal}
        onOpenFullscreen={(product) => openFullscreenViewer(product, 0)}
        onOpenTracking={onOpenTracking}
        onOpenSupport={onOpenSupport}
        onOpenSafetyRights={onOpenSafetyRights}
        onScrollToCatalog={() => {
          const el = document.getElementById('catalog');
          el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}
      />

      <MobileProFeaturesFlash
        storeSettings={storeSettings}
        pages={storePages}
      />

      {/* Myntra-style WEAVES TO BROWSE + Quick-Pick Mood Tiles + Amazon-style 2x2 Deal Groups */}
      <MobileProductDiscovery
        products={activeProducts}
        activeMood={activeMood}
        onSelectMood={(mood) => {
          setActiveMood(mood);
          setSearchQuery('');
          setActiveWeave('All');
          if (mood === 'for-you') {
            setActiveCategory('All');
            setPriceRange('all');
            setInStockOnly(false);
            setSortBy('featured');
          } else if (mood === 'best-deals') {
            setActiveCategory('All');
            setPriceRange('all');
            setInStockOnly(false);
            setSortBy('discount-desc');
          } else if (mood === 'under-10k') {
            setActiveCategory('All');
            setPriceRange('under10k');
            setInStockOnly(false);
            setSortBy('price-asc');
          } else if (mood === 'bridal') {
            setActiveCategory('Bridal Saree');
            setPriceRange('all');
            setInStockOnly(false);
            setSortBy('featured');
          } else if (mood === 'in-stock') {
            setActiveCategory('All');
            setPriceRange('all');
            setInStockOnly(true);
            setSortBy('featured');
          }
        }}
        onSelectCategory={(cat) => {
          setActiveCategory(cat);
          setActiveWeave('All');
          setPriceRange('all');
        }}
        onSelectWeave={(weave) => {
          setActiveCategory('All');
          setActiveWeave(weave);
        }}
        onOpenProduct={openProductModal}
        onOpenFullscreen={(product) => openFullscreenViewer(product, 0)}
        onScrollToCatalog={() => {
          const el = document.getElementById('catalog');
          el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }}
      />

      {/* Section 3: Multi-Catalog Product Collection (Pill Search + Pill Filters + Crisp Rounded Cards) */}
      <section id="catalog" className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 scroll-mt-16">
        {/* Pill Search Bar w/ Integrated Barcode Scanner (matches Amazon mobile header search) */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-[#E5E0D8]">
          <div>
            <p className="text-[11px] sm:text-xs text-[#78716C] mb-0.5">
              Curated Boutique Inventory · Multi-Size &amp; Color Options · INR Pricing
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#1C1917]">
              {activeCategory === 'All' ? 'Complete Boutique Collection' : `${activeCategory} Catalog`}
            </h2>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto">
            <div className="flex-1 md:w-80 flex items-center gap-2 pl-3.5 pr-1.5 py-1 min-h-[44px] bg-white border border-[#D6D3CD] rounded-full shadow-xs focus-within:border-[#8B1E24] focus-within:ring-2 focus-within:ring-[#8B1E24]/15">
              <Search className="w-4 h-4 text-[#57534E] shrink-0" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search saree, lehenga, suit, SKU..."
                aria-label="Search boutique collection"
                className="flex-1 min-w-0 bg-transparent text-sm text-[#1C1917] placeholder:text-[#78716C] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowScanner(true)}
                aria-label="Scan barcode"
                className="shrink-0 w-9 h-9 rounded-full bg-[#F7F3FA] hover:bg-[#8B1E24] hover:text-white text-[#8B1E24] flex items-center justify-center transition-colors"
              >
                <ScanLine className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Crisp Horizontal Pill Filter Bar (matches screenshot: Categories ▾ | Weave ▾ | Sort | Under ₹10k | In Stock | Wishlist) */}
        <div className="py-3.5 flex items-center gap-2 overflow-x-auto no-scrollbar">
          <div className="relative shrink-0">
            <select
              aria-label="Filter by category"
              value={activeCategory}
              onChange={(e) => {
                setActiveCategory(e.target.value);
                setActiveWeave('All');
              }}
              className="px-4 py-2 min-h-[40px] rounded-full bg-white border border-[#D4D4D8] text-xs font-semibold text-[#1C1917] hover:border-[#8B1E24] focus:outline-none focus:border-[#8B1E24]"
            >
              {catalogCategories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat === 'All' ? 'Categories: All' : cat}
                </option>
              ))}
            </select>
          </div>

          <div className="relative shrink-0">
            <select
              aria-label="Filter by weave"
              value={activeWeave}
              onChange={(e) => setActiveWeave(e.target.value)}
              className="px-4 py-2 min-h-[40px] rounded-full bg-white border border-[#D4D4D8] text-xs font-semibold text-[#1C1917] hover:border-[#8B1E24] focus:outline-none focus:border-[#8B1E24]"
            >
              {weaves.map((w) => (
                <option key={w} value={w}>
                  {w === 'All' ? 'Weave: All' : w}
                </option>
              ))}
            </select>
          </div>

          <div className="relative shrink-0 flex items-center">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#57534E] absolute left-3.5 pointer-events-none" />
            <select
              aria-label="Sort products"
              value={sortBy}
              onChange={(e) =>
                setSortBy(
                  e.target.value as
                    | 'featured'
                    | 'discount-desc'
                    | 'price-asc'
                    | 'price-desc'
                )
              }
              className="pl-8 pr-3.5 py-2 min-h-[40px] rounded-full bg-white border border-[#D4D4D8] text-xs font-semibold text-[#1C1917] hover:border-[#8B1E24] focus:outline-none focus:border-[#8B1E24]"
            >
              <option value="featured">Sort: Featured</option>
              <option value="discount-desc">Sort: Best Discount</option>
              <option value="price-asc">Price: Low to High</option>
              <option value="price-desc">Price: High to Low</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() =>
              setPriceRange((prev) => (prev === 'under10k' ? 'all' : 'under10k'))
            }
            className={`shrink-0 px-4 py-2 min-h-[40px] rounded-full border text-xs font-semibold whitespace-nowrap transition-colors ${
              priceRange === 'under10k'
                ? 'border-[#8B1E24] bg-[#8B1E24] text-white'
                : 'border-[#D4D4D8] bg-white text-[#1C1917] hover:border-[#8B1E24]'
            }`}
          >
            Under ₹10k
          </button>

          <button
            type="button"
            onClick={() => setInStockOnly((v) => !v)}
            className={`shrink-0 px-4 py-2 min-h-[40px] rounded-full border text-xs font-semibold whitespace-nowrap transition-colors ${
              inStockOnly
                ? 'border-[#166534] bg-[#F0FDF4] text-[#166534]'
                : 'border-[#D4D4D8] bg-white text-[#1C1917] hover:border-[#166534]'
            }`}
          >
            In Stock
          </button>

          <button
            type="button"
            onClick={() => setWishlistOnly((v) => !v)}
            className={`shrink-0 inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-full border text-xs font-semibold whitespace-nowrap transition-colors ${
              wishlistOnly
                ? 'border-[#8B1E24] bg-[#FDF2F2] text-[#8B1E24]'
                : 'border-[#D4D4D8] bg-white text-[#1C1917] hover:border-[#8B1E24]'
            }`}
          >
            <Heart className={`w-3.5 h-3.5 ${wishlistOnly ? 'fill-[#8B1E24]' : ''}`} />
            Wishlist ({wishlistIds.length})
          </button>
        </div>

        {/* Mobile item count & tap-to-zoom cue */}
        {filteredProducts.length > 0 && (
          <div className="flex items-center justify-between md:hidden text-[11px] text-[#78716C] mb-2">
            <span>{filteredProducts.length} boutique pieces</span>
            <span className="font-medium text-[#8B1E24]">Tap expand icon for Full Screen</span>
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6 mt-2">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="bg-white border border-[#E5E0D8] rounded-2xl h-96 animate-pulse"
              />
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white border border-[#E5E0D8] rounded-2xl p-12 text-center mt-2">
            <p className="font-display text-2xl text-[#1C1917] mb-2">No matching pieces found</p>
            <p className="text-sm text-[#57534E] mb-4">
              Try resetting your catalog, weave, or search filters.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveCategory('All');
                setActiveWeave('All');
                setPriceRange('all');
                setInStockOnly(false);
                setWishlistOnly(false);
                setSortBy('featured');
                setActiveMood('for-you');
              }}
              className="px-5 py-2.5 min-h-[44px] rounded-full bg-[#8B1E24] text-white text-xs font-medium"
            >
              Reset All Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 md:gap-6 mt-1">
            {filteredProducts.map((product) => {
              const outOfStock = product.stock <= 0;
              const isWishlisted = wishlistIds.includes(product.id);
              const gallery = getProductGallery(product);
              const colors = getProductColors(product);
              const sizes = getProductSizes(product);
              const discountPct =
                product.mrpInr && product.mrpInr > product.priceInr
                  ? Math.round(((product.mrpInr - product.priceInr) / product.mrpInr) * 100)
                  : 0;

              return (
                <article
                  key={product.id}
                  className="group bg-white border border-[#E5E0D8] rounded-2xl overflow-hidden flex flex-col shadow-xs transition-transform duration-200 hover:-translate-y-0.5"
                >
                  <div className="relative aspect-[4/3] bg-[#FAF8F5] border-b border-[#E5E0D8] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => openProductModal(product)}
                      className="block w-full h-full text-left p-1.5"
                    >
                      <SafeProductImage
                        src={gallery[0] || product.imageUrl}
                        alt={product.name}
                        weave={product.weave}
                        className="w-full h-full object-contain transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => openFullscreenViewer(product, 0)}
                      aria-label={`View ${product.name} in full screen`}
                      className="absolute top-2.5 left-2.5 min-h-[38px] px-2.5 rounded-full bg-white/95 border border-[#E5E0D8] inline-flex items-center gap-1 text-[11px] font-medium text-[#1C1917] hover:text-[#8B1E24] hover:border-[#8B1E24] transition-colors shadow-xs"
                    >
                      <Maximize2 className="w-3.5 h-3.5 text-[#8B1E24]" />
                      <span>Full Screen</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => toggleWishlist(product.id)}
                      aria-label={isWishlisted ? `Remove ${product.name} from wishlist` : `Save ${product.name} to wishlist`}
                      className="absolute top-2.5 right-2.5 w-10 h-10 rounded-full bg-white/95 border border-[#E5E0D8] flex items-center justify-center text-[#57534E] hover:text-[#8B1E24] hover:border-[#8B1E24] transition-colors shadow-xs"
                    >
                      <Heart
                        className={`w-4 h-4 ${isWishlisted ? 'fill-[#8B1E24] text-[#8B1E24]' : ''}`}
                      />
                    </button>
                    <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5">
                      {discountPct > 0 && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-[#B91C1C] text-white text-[10px] font-bold tabular-nums shadow-xs">
                          {discountPct}% off
                        </span>
                      )}
                      {gallery.length > 1 && (
                        <button
                          type="button"
                          onClick={() => openFullscreenViewer(product, 0)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/95 border border-[#E5E0D8] text-[10px] font-mono text-[#1C1917]"
                        >
                          <Images className="w-3 h-3 text-[#8B1E24]" />
                          {gallery.length}
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-[#78716C] mb-1.5">
                        <span className="font-medium text-[#8B1E24]">
                          {product.category || 'Saree'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{product.weave}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            outOfStock
                              ? 'text-[#B91C1C]'
                              : product.stock <= 3
                                ? 'text-[#9A3412] font-medium'
                                : 'text-[#166534]'
                          }
                        >
                          {outOfStock
                            ? 'Sold Out'
                            : product.stock <= 3
                              ? `Only ${product.stock} left`
                              : `${product.stock} in stock`}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openProductModal(product)}
                        className="text-left"
                      >
                        <h3 className="text-sm sm:text-base font-semibold text-[#1C1917] group-hover:text-[#8B1E24] transition-colors line-clamp-1">
                          {product.name}
                        </h3>
                      </button>
                      <p className="text-xs text-[#57534E] mt-1 line-clamp-2">
                        {product.description}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[#78716C]">
                        <span>
                          Colors: {colors.length > 1 ? `${colors.length} options` : colors[0]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Sizes: {sizes.length > 1 ? sizes.slice(0, 3).join(', ') : sizes[0]}
                          {sizes.length > 3 ? ` +${sizes.length - 3}` : ''}
                        </span>
                        {product.videoUrl && (
                          <button
                            type="button"
                            onClick={() => {
                              openProductModal(product);
                              setModalMediaMode('video');
                            }}
                            className="inline-flex items-center gap-1 font-medium text-[#8B1E24] hover:underline"
                          >
                            <Film className="w-3 h-3" />
                            Video
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 pt-3.5 border-t border-[#E5E0D8] flex items-center justify-between gap-2">
                      <div className="tabular-nums">
                        <span className="font-mono text-sm sm:text-base font-semibold text-[#1C1917]">
                          ₹{product.priceInr.toLocaleString('en-IN')}
                        </span>
                        {product.mrpInr && product.mrpInr > product.priceInr && (
                          <span className="ml-1.5 font-mono text-[11px] text-[#78716C] line-through">
                            ₹{product.mrpInr.toLocaleString('en-IN')}
                          </span>
                        )}
                        {discountPct > 0 && (
                          <span className="ml-1.5 text-[11px] font-medium text-[#166534]">
                            {discountPct}% off
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleShareProduct(product)}
                          aria-label={`Share ${product.name}`}
                          className="p-2.5 min-h-[40px] min-w-[40px] flex items-center justify-center border border-[#E5E0D8] text-[#57534E] hover:text-[#8B1E24] hover:border-[#8B1E24] transition-colors"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={outOfStock}
                          onClick={() =>
                            colors.length > 1 || sizes.length > 1
                              ? openProductModal(product)
                              : onAddToCart(product, colors[0], sizes[0])
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] disabled:bg-[#D6D3CD] disabled:text-[#78716C] transition-colors whitespace-nowrap"
                        >
                          <ShoppingBag className="w-3.5 h-3.5" />
                          {outOfStock
                            ? 'Unavailable'
                            : colors.length > 1 || sizes.length > 1
                              ? 'Select'
                              : 'Add'}
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 4: Craftsmanship, Satna Boutique & Consumer Safety Rights */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 border border-[#E5E0D8] bg-white items-stretch">
          <div className="lg:col-span-5 bg-[#F2EFE9] min-h-[260px] relative">
            <SafeProductImage
              src="/src/assets/images/sarika_weaver_craft_1797135199711.jpg"
              alt="Master handloom weaver crafting pure silk saree"
              weave="Master Loom Craft"
              className="w-full h-full object-cover lg:absolute lg:inset-0"
            />
          </div>
          <div className="lg:col-span-7 p-7 sm:p-10 flex flex-col justify-between">
            <div>
              <p className="text-xs text-[#8B1E24] font-medium mb-2">
                Satna Boutique & Pan-India Dispatch
              </p>
              <h2 className="font-display text-3xl font-semibold text-[#1C1917] [text-wrap:balance]">
                From Pit Loom to Jaystambh Chowk, Satna
              </h2>
              <p className="mt-3 text-sm text-[#57534E] leading-relaxed">
                Every saree, bridal lehenga, salwar suit, and kids wear piece at SARI-KA carries a scannable barcode, optional 5% GST PDF invoice, and insured courier or same-day Satna local delivery. Visit us at{' '}
                <strong className="text-[#1C1917] font-medium">{storeSettings.address}</strong>.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 sm:grid-cols-3 gap-4 pt-6 border-t border-[#E5E0D8]">
              <div>
                <p className="text-xs text-[#78716C]">Payments & QR</p>
                <p className="text-sm font-medium text-[#1C1917] mt-0.5">UPI QR · QR Scan · Cash · Cards</p>
              </div>
              <div>
                <p className="text-xs text-[#78716C]">Consumer & Return Rights</p>
                <button
                  type="button"
                  onClick={() => onOpenSafetyRights('rights')}
                  className="text-sm font-medium text-[#8B1E24] underline underline-offset-4 mt-0.5"
                >
                  7-Day Policy & Rights
                </button>
              </div>
              <div>
                <p className="text-xs text-[#78716C]">Concierge & Styling</p>
                <button
                  type="button"
                  onClick={onOpenSupport}
                  className="text-sm font-medium text-[#8B1E24] underline underline-offset-4 mt-0.5"
                >
                  Live Support Chat
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* 4-Pillar Consumer Safety & Legal Protection Charter */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => onOpenSafetyRights('terms')}
            className="text-left bg-white border border-[#E5E0D8] p-5 hover:border-[#8B1E24] transition-colors"
          >
            <Award className="w-5 h-5 text-[#8B1E24] mb-2.5" />
            <h3 className="text-sm font-semibold text-[#1C1917]">Handloom & Silk Verified</h3>
            <p className="text-xs text-[#57534E] mt-1">
              Barcode-certified artisan authenticity on every weave, lehenga, and suit.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onOpenSafetyRights('security')}
            className="text-left bg-white border border-[#E5E0D8] p-5 hover:border-[#8B1E24] transition-colors"
          >
            <Lock className="w-5 h-5 text-[#8B1E24] mb-2.5" />
            <h3 className="text-sm font-semibold text-[#1C1917]">2FA & Encrypted UPI</h3>
            <p className="text-xs text-[#57534E] mt-1">
              Verified merchant UPI QR, 2FA login protection, and role-based security.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onOpenSafetyRights('rights')}
            className="text-left bg-white border border-[#E5E0D8] p-5 hover:border-[#8B1E24] transition-colors"
          >
            <Scale className="w-5 h-5 text-[#8B1E24] mb-2.5" />
            <h3 className="text-sm font-semibold text-[#1C1917]">7-Day Returns & Grievance</h3>
            <p className="text-xs text-[#57534E] mt-1">
              3-day refund SLA, PDF GST invoices, and direct Satna redressal desk.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onOpenSafetyRights('privacy')}
            className="text-left bg-white border border-[#E5E0D8] p-5 hover:border-[#8B1E24] transition-colors"
          >
            <ShieldCheck className="w-5 h-5 text-[#8B1E24] mb-2.5" />
            <h3 className="text-sm font-semibold text-[#1C1917]">Privacy & Data Rights</h3>
            <p className="text-xs text-[#57534E] mt-1">
              Isolated private PII records, zero ad brokers, and full data erasure rights.
            </p>
          </button>
        </div>
      </section>

      {/* Rich Product Detail Modal (Multi-Image Gallery, Full Screen, Zoom, Color/Size Swatches) */}
      {selectedProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-start sm:items-center justify-center p-2 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-4xl bg-white border border-[#E5E0D8] grid grid-cols-1 md:grid-cols-2 my-2 sm:my-8">
            <div className="bg-[#FAF8F5] flex flex-col">
              <div className="aspect-[4/3] sm:aspect-auto sm:flex-1 sm:min-h-[380px] relative overflow-hidden bg-[#FAF8F5]">
                {modalMediaMode === 'video' && selectedProduct.videoUrl && !videoFailed ? (
                  <video
                    src={selectedProduct.videoUrl}
                    controls
                    playsInline
                    onError={() => setVideoFailed(true)}
                    className="w-full h-full object-contain bg-black"
                  />
                ) : (
                  <div className="w-full h-full overflow-auto flex items-center justify-center p-2">
                    <button
                      type="button"
                      onClick={() =>
                        imageZoomed
                          ? setImageZoomed(false)
                          : openFullscreenViewer(selectedProduct, modalGalleryIndex)
                      }
                      className="w-full h-full flex items-center justify-center focus:outline-none"
                      aria-label={`Open ${selectedProduct.name} full screen`}
                    >
                      <SafeProductImage
                        src={activeModalImage}
                        alt={selectedProduct.name}
                        weave={selectedProduct.weave}
                        className={`w-full h-full object-contain transition-transform duration-300 ${
                          imageZoomed ? 'scale-150 cursor-zoom-out' : 'cursor-zoom-in'
                        }`}
                      />
                    </button>
                  </div>
                )}

                {modalMediaMode === 'image' && (
                  <div className="absolute bottom-3 right-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        openFullscreenViewer(selectedProduct, modalGalleryIndex)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-[#1C1917] text-white text-xs font-medium hover:bg-[#332E2A]"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                      Full Screen
                    </button>
                    <button
                      type="button"
                      onClick={() => setImageZoomed((z) => !z)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] bg-white/95 border border-[#E5E0D8] text-xs font-medium text-[#1C1917]"
                    >
                      {imageZoomed ? (
                        <>
                          <ZoomOut className="w-3.5 h-3.5 text-[#8B1E24]" />
                          Reset
                        </>
                      ) : (
                        <>
                          <ZoomIn className="w-3.5 h-3.5 text-[#8B1E24]" />
                          Zoom
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Multi-Catalogue Image Thumbnail Strip */}
              {modalGallery.length > 1 && (
                <div className="p-2.5 bg-white border-t border-[#E5E0D8] flex items-center gap-2 overflow-x-auto no-scrollbar">
                  {modalGallery.map((imgUrl, idx) => (
                    <button
                      key={`${idx}_${imgUrl.slice(0, 20)}`}
                      type="button"
                      onClick={() => {
                        setModalMediaMode('image');
                        setModalGalleryIndex(idx);
                        setImageZoomed(false);
                      }}
                      className={`shrink-0 w-14 h-14 border overflow-hidden ${
                        modalMediaMode === 'image' && modalGalleryIndex === idx
                          ? 'border-[#8B1E24] ring-1 ring-[#8B1E24]'
                          : 'border-[#E5E0D8]'
                      }`}
                    >
                      <SafeProductImage
                        src={imgUrl}
                        alt={`${selectedProduct.name} view ${idx + 1}`}
                        weave={selectedProduct.weave}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              {selectedProduct.videoUrl && (
                <div className="flex border-t border-[#E5E0D8] bg-white">
                  <button
                    type="button"
                    onClick={() => setModalMediaMode('image')}
                    className={`flex-1 py-2.5 text-xs font-medium ${
                      modalMediaMode === 'image'
                        ? 'bg-[#8B1E24] text-white'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    Photos ({Math.max(1, modalGallery.length)})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoFailed(false);
                      setModalMediaMode('video');
                    }}
                    className={`flex-1 py-2.5 text-xs font-medium inline-flex items-center justify-center gap-1.5 ${
                      modalMediaMode === 'video'
                        ? 'bg-[#8B1E24] text-white'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    <Film className="w-3.5 h-3.5" />
                    Drape Video
                  </button>
                </div>
              )}
            </div>

            <div className="p-6 sm:p-8 flex flex-col justify-between">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <p className="text-xs text-[#78716C]">
                    <span className="font-medium text-[#8B1E24]">
                      {selectedProduct.category || 'Saree'}
                    </span>{' '}
                    · {selectedProduct.weave} · {selectedProduct.origin || 'Satna Boutique'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSelectedProduct(null)}
                    aria-label="Close product details"
                    className="p-1.5 text-[#57534E] hover:text-[#1C1917]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <h3 className="font-display text-2xl font-semibold text-[#1C1917] mt-1">
                  {selectedProduct.name}
                </h3>

                <div className="mt-2.5 flex flex-wrap items-baseline gap-2.5">
                  <span className="font-mono text-xl font-semibold text-[#8B1E24] tabular-nums">
                    ₹{selectedProduct.priceInr.toLocaleString('en-IN')}
                  </span>
                  {selectedProduct.mrpInr && selectedProduct.mrpInr > selectedProduct.priceInr && (
                    <span className="font-mono text-sm text-[#78716C] line-through tabular-nums">
                      ₹{selectedProduct.mrpInr.toLocaleString('en-IN')}
                    </span>
                  )}
                  <span className="text-xs text-[#57534E]">
                    · {selectedProduct.stock > 0 ? `${selectedProduct.stock} ready in vault` : 'Sold Out'}
                  </span>
                </div>

                <p className="text-sm text-[#57534E] mt-2.5 leading-relaxed">
                  {selectedProduct.description}
                </p>

                {/* Interactive Color Option Selector */}
                <div className="mt-4 space-y-1.5">
                  <p className="text-xs font-medium text-[#1C1917]">
                    Color: <span className="text-[#8B1E24]">{modalColor}</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {getProductColors(selectedProduct).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setModalColor(c)}
                        className={`px-3 py-1.5 text-xs border transition-colors ${
                          modalColor === c
                            ? 'border-[#8B1E24] bg-[#FDF2F2] text-[#8B1E24] font-medium'
                            : 'border-[#E5E0D8] bg-white text-[#57534E] hover:border-[#8B1E24]'
                        }`}
                      >
                        {c}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Interactive Size Option Selector */}
                <div className="mt-3 space-y-1.5">
                  <p className="text-xs font-medium text-[#1C1917]">
                    Size / Fit: <span className="text-[#8B1E24]">{modalSize}</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {getProductSizes(selectedProduct).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        onClick={() => setModalSize(sz)}
                        className={`px-3 py-1.5 text-xs border transition-colors ${
                          modalSize === sz
                            ? 'border-[#8B1E24] bg-[#FDF2F2] text-[#8B1E24] font-medium'
                            : 'border-[#E5E0D8] bg-white text-[#57534E] hover:border-[#8B1E24]'
                        }`}
                      >
                        {sz}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Pincode Delivery Estimator */}
                <div className="mt-4 p-3 bg-[#FAF8F5] border border-[#E5E0D8]">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1C1917]">
                      <Truck className="w-3.5 h-3.5 text-[#8B1E24]" />
                      Delivery & Dispatch Check
                    </span>
                    <input
                      type="text"
                      maxLength={6}
                      value={pincode}
                      onChange={(e) => setPincode(e.target.value)}
                      placeholder="Pincode"
                      aria-label="Delivery pincode"
                      className="w-24 px-2 py-1 bg-white border border-[#E5E0D8] text-xs font-mono text-center"
                    />
                  </div>
                  <p className="text-[11px] text-[#57534E]">{deliveryEstimate}</p>
                </div>

                {/* Structured PDP Information Tabs */}
                <div className="mt-4 border-b border-[#E5E0D8] flex gap-4 text-xs font-medium">
                  {(
                    [
                      { id: 'specs', label: 'Details & Purity' },
                      { id: 'care', label: 'Care & Drape' },
                      { id: 'rights', label: '7-Day Returns' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setModalDetailsTab(t.id)}
                      className={`pb-2 border-b-2 transition-colors ${
                        modalDetailsTab === t.id
                          ? 'border-[#8B1E24] text-[#1C1917]'
                          : 'border-transparent text-[#78716C] hover:text-[#1C1917]'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {modalDetailsTab === 'specs' && (
                  <div className="mt-3 space-y-1.5 text-xs text-[#57534E]">
                    <p>
                      <span className="text-[#78716C]">Catalog:</span>{' '}
                      {selectedProduct.category || 'Saree'}
                    </p>
                    <p>
                      <span className="text-[#78716C]">Fabric:</span>{' '}
                      {selectedProduct.fabric || 'Pure Silk Handloom'}
                    </p>
                    <p>
                      <span className="text-[#78716C]">SKU:</span>{' '}
                      <span className="font-mono">{selectedProduct.sku}</span>
                    </p>
                    <div className="pt-1.5">
                      <SvgBarcode code={selectedProduct.barcode} height={26} />
                    </div>
                  </div>
                )}

                {modalDetailsTab === 'care' && (
                  <div className="mt-3 space-y-1.5 text-xs text-[#57534E]">
                    <p className="inline-flex items-center gap-1.5 text-[#1C1917] font-medium">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#166534]" />
                      Dry Clean Recommended · Store in Breathable Muslin
                    </p>
                    <p>
                      Avoid direct perfume spray on zari or zardozi embroidery. Store folded or hung with soft acid-free tissue.
                    </p>
                  </div>
                )}

                {modalDetailsTab === 'rights' && (
                  <div className="mt-3 space-y-2 text-xs text-[#57534E]">
                    <p>{storeSettings.returnPolicy}</p>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedProduct(null);
                        onOpenSafetyRights('rights');
                      }}
                      className="text-[#8B1E24] font-medium underline underline-offset-4"
                    >
                      View Full Consumer & Privacy Charter
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-5 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={selectedProduct.stock <= 0}
                  onClick={() => {
                    onAddToCart(selectedProduct, modalColor, modalSize);
                    setSelectedProduct(null);
                  }}
                  className="flex-1 min-w-[160px] py-3 min-h-[44px] bg-[#8B1E24] text-white text-sm font-medium hover:bg-[#6E161B] disabled:bg-[#D6D3CD]"
                >
                  {selectedProduct.stock > 0 ? 'Add Selected to Bag' : 'Out of Stock'}
                </button>
                <button
                  type="button"
                  onClick={() => toggleWishlist(selectedProduct.id)}
                  aria-label="Toggle wishlist"
                  className="px-3.5 py-3 min-h-[44px] border border-[#E5E0D8] text-xs font-medium text-[#1C1917] hover:border-[#8B1E24] inline-flex items-center gap-1.5"
                >
                  <Heart
                    className={`w-4 h-4 ${
                      wishlistIds.includes(selectedProduct.id)
                        ? 'fill-[#8B1E24] text-[#8B1E24]'
                        : 'text-[#57534E]'
                    }`}
                  />
                  {wishlistIds.includes(selectedProduct.id) ? 'Saved' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareProduct(selectedProduct)}
                  className="px-4 py-3 min-h-[44px] border border-[#E5E0D8] text-xs font-medium text-[#1C1917] hover:border-[#8B1E24]"
                >
                  Share
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Full-Screen Mobile & Desktop Product Image Viewer */}
      {fullscreenProduct && (() => {
        const fsGallery = getProductGallery(fullscreenProduct);
        const fsImage = fsGallery[fullscreenIndex] || fullscreenProduct.imageUrl || '';
        const fsColors = getProductColors(fullscreenProduct);
        const fsSizes = getProductSizes(fullscreenProduct);

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`${fullscreenProduct.name} full screen viewer`}
            className="fixed inset-0 z-[70] bg-black/95 text-white flex flex-col"
          >
            {/* Top Toolbar */}
            <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-white/15 shrink-0">
              <div className="min-w-0">
                <p className="text-[11px] text-[#E2B96F] truncate">
                  {fullscreenProduct.category || 'Saree'} · {fullscreenProduct.weave}
                  {fsGallery.length > 1 ? ` · Photo ${fullscreenIndex + 1} of ${fsGallery.length}` : ''}
                </p>
                <h3 className="text-sm sm:text-base font-semibold truncate">
                  {fullscreenProduct.name}
                </h3>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setFullscreenZoomed((z) => !z)}
                  className="inline-flex items-center gap-1.5 px-3 min-h-[44px] border border-white/25 bg-white/10 text-xs font-medium text-white hover:bg-white/20"
                >
                  {fullscreenZoomed ? (
                    <>
                      <ZoomOut className="w-4 h-4" />
                      <span>1x Fit</span>
                    </>
                  ) : (
                    <>
                      <ZoomIn className="w-4 h-4" />
                      <span>2x Zoom</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenProduct(null)}
                  aria-label="Close full screen viewer"
                  className="w-11 h-11 flex items-center justify-center border border-white/25 bg-white/10 text-white hover:bg-[#8B1E24]"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Center Full-Screen Image Canvas with Touch Swipe & Pan Zoom */}
            <div
              className={`flex-1 relative overflow-auto flex p-2 sm:p-6 ${
                fullscreenZoomed ? 'items-start justify-start' : 'items-center justify-center'
              }`}
              onTouchStart={(e) => {
                if (!fullscreenZoomed && e.touches[0]) {
                  setTouchStartX(e.touches[0].clientX);
                }
              }}
              onTouchEnd={(e) => {
                if (fullscreenZoomed || touchStartX === null || fsGallery.length <= 1) {
                  setTouchStartX(null);
                  return;
                }
                const endX = e.changedTouches[0]?.clientX ?? touchStartX;
                const delta = endX - touchStartX;
                if (delta > 45) {
                  setFullscreenIndex((prev) => (prev - 1 + fsGallery.length) % fsGallery.length);
                } else if (delta < -45) {
                  setFullscreenIndex((prev) => (prev + 1) % fsGallery.length);
                }
                setTouchStartX(null);
              }}
            >
              <button
                type="button"
                onClick={() => setFullscreenZoomed((z) => !z)}
                aria-label={fullscreenZoomed ? 'Zoom out to fit screen' : 'Zoom in 2x on garment'}
                className={
                  fullscreenZoomed
                    ? 'shrink-0 focus:outline-none cursor-zoom-out'
                    : 'max-h-full max-w-full flex items-center justify-center focus:outline-none cursor-zoom-in'
                }
              >
                <SafeProductImage
                  src={fsImage}
                  alt={fullscreenProduct.name}
                  weave={fullscreenProduct.weave}
                  className={
                    fullscreenZoomed
                      ? 'max-w-none w-[185vw] sm:w-[140vw] h-auto object-contain'
                      : 'max-h-[calc(100vh-12rem)] max-w-full w-auto h-auto object-contain'
                  }
                />
              </button>

              {fsGallery.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous product photo"
                    onClick={() => {
                      setFullscreenZoomed(false);
                      setFullscreenIndex((prev) => (prev - 1 + fsGallery.length) % fsGallery.length);
                    }}
                    className="fixed left-2 sm:left-4 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center bg-black/70 border border-white/25 text-white hover:bg-[#8B1E24]"
                  >
                    <ChevronLeft className="w-5 h-5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next product photo"
                    onClick={() => {
                      setFullscreenZoomed(false);
                      setFullscreenIndex((prev) => (prev + 1) % fsGallery.length);
                    }}
                    className="fixed right-2 sm:right-4 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center bg-black/70 border border-white/25 text-white hover:bg-[#8B1E24]"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>
                </>
              )}
            </div>

            {/* Bottom Thumbnail Strip + Direct Action Bar */}
            <div className="border-t border-white/15 bg-black/90 px-4 py-3 space-y-2.5 shrink-0">
              {fsGallery.length > 1 && (
                <div className="flex items-center justify-center gap-2 overflow-x-auto no-scrollbar">
                  {fsGallery.map((imgUrl, idx) => (
                    <button
                      key={`fs_${idx}_${imgUrl.slice(0, 16)}`}
                      type="button"
                      onClick={() => {
                        setFullscreenZoomed(false);
                        setFullscreenIndex(idx);
                      }}
                      className={`shrink-0 w-12 h-12 border overflow-hidden ${
                        fullscreenIndex === idx
                          ? 'border-[#E2B96F] ring-2 ring-[#E2B96F]'
                          : 'border-white/25 opacity-70 hover:opacity-100'
                      }`}
                    >
                      <SafeProductImage
                        src={imgUrl}
                        alt={`${fullscreenProduct.name} thumbnail ${idx + 1}`}
                        weave={fullscreenProduct.weave}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="font-mono tabular-nums">
                  <span className="text-base font-semibold text-white">
                    ₹{fullscreenProduct.priceInr.toLocaleString('en-IN')}
                  </span>
                  {fullscreenProduct.mrpInr &&
                    fullscreenProduct.mrpInr > fullscreenProduct.priceInr && (
                      <span className="ml-2 text-xs text-white/60 line-through">
                        ₹{fullscreenProduct.mrpInr.toLocaleString('en-IN')}
                      </span>
                    )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      openProductModal(fullscreenProduct);
                      setFullscreenProduct(null);
                    }}
                    className="px-4 min-h-[44px] border border-white/30 text-xs font-medium text-white hover:bg-white/10"
                  >
                    Options &amp; Details
                  </button>
                  <button
                    type="button"
                    disabled={fullscreenProduct.stock <= 0}
                    onClick={() => {
                      onAddToCart(fullscreenProduct, fsColors[0], fsSizes[0]);
                      setFullscreenProduct(null);
                    }}
                    className="px-4 min-h-[44px] bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] disabled:bg-white/20"
                  >
                    {fullscreenProduct.stock > 0 ? 'Add to Bag' : 'Sold Out'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {showScanner && (
        <BarcodeScannerModal
          onDetected={handleBarcodeDetected}
          onClose={() => setShowScanner(false)}
        />
      )}

      {shareToast && (
        <div className="fixed bottom-5 right-5 z-50 bg-[#1C1917] text-white px-4 py-2.5 text-xs font-medium">
          {shareToast}
        </div>
      )}
    </div>
  );
};
