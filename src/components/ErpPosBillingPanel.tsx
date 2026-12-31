import React, { useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  Copy,
  CreditCard,
  FileDown,
  MapPin,
  MessageCircle,
  Minus,
  Plus,
  QrCode,
  Receipt,
  ScanLine,
  Search,
  Share2,
  Smartphone,
  Tag,
  Trash2,
  Truck,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { SATNA_STORE_COORDS, STORE_CATALOG_CATEGORIES } from '../data/storeDefaults';
import type {
  CartItem,
  DeliveryType,
  Order,
  OrderPrivateContact,
  PaymentMethod,
  PincodeDeliveryRule,
  Product,
  StoreSettings,
} from '../types';
import type { BillingDialogTab } from './ErpBillingDialogModal';
import { BarcodeScannerModal } from './BarcodeWidget';
import { InvoiceModal } from './InvoiceModal';
import { downloadPdfBlob, generateInvoicePdf } from '../utils/pdfInvoice';
import {
  isValidIndianMobile,
  readDefaultGstEnabled,
  sendInvoicePdfOnWhatsApp,
  type WhatsAppPdfSendResult,
} from '../utils/whatsappInvoice';
import { COUPON_TIERS, resolveCouponApplication } from '../utils/coupons';
import { resolvePincodeDelivery } from '../utils/pincodeDelivery';

interface ErpPosBillingPanelProps {
  user: User;
  products: Product[];
  storeSettings: StoreSettings;
  pincodeRules?: PincodeDeliveryRule[];
  onOpenBillingDialog?: (tab: BillingDialogTab) => void;
  onNotify: (msg: string) => void;
}

export const ErpPosBillingPanel: React.FC<ErpPosBillingPanelProps> = ({
  user,
  products,
  storeSettings,
  pincodeRules = [],
  onOpenBillingDialog,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [showScanner, setShowScanner] = useState(false);
  const [billItems, setBillItems] = useState<CartItem[]>([]);
  const [scanMessage, setScanMessage] = useState<string | null>(null);

  const [customerName, setCustomerName] = useState('Walk-In Customer');
  const [phone, setPhone] = useState('');
  const [pincode, setPincode] = useState('485001');
  const [shippingAddress, setShippingAddress] = useState(
    'Counter Billing · SARI-KA Satna (M.P.) 485001'
  );
  const [deliveryType, setDeliveryType] = useState<DeliveryType>('SATNA_LOCAL');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI_QR');
  const [markPaidNow, setMarkPaidNow] = useState(true);
  const [utrRef, setUtrRef] = useState('');
  const [includeGst, setIncludeGst] = useState<boolean>(readDefaultGstEnabled);
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [couponEntry, setCouponEntry] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [createdContact, setCreatedContact] = useState<OrderPrivateContact | null>(null);
  const [invoiceMobile, setInvoiceMobile] = useState('');
  const [sendingToMobile, setSendingToMobile] = useState(false);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [waResult, setWaResult] = useState<WhatsAppPdfSendResult | null>(null);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (categoryFilter !== 'All' && (p.category || 'Saree') !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.weave.toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, categoryFilter]);

  const subtotalInr = useMemo(
    () => billItems.reduce((sum, i) => sum + i.priceInr * i.quantity, 0),
    [billItems]
  );
  const couponResolution = useMemo(
    () => resolveCouponApplication(subtotalInr, appliedCouponCode),
    [subtotalInr, appliedCouponCode]
  );
  const discountInr = couponResolution.discountInr;
  const taxableSubtotalInr = Math.max(0, subtotalInr - discountInr);
  const gstInr = includeGst ? Math.round(taxableSubtotalInr * 0.05) : 0;
  const pincodeResult = useMemo(
    () => resolvePincodeDelivery(pincode, subtotalInr, pincodeRules),
    [pincode, subtotalInr, pincodeRules]
  );
  const shippingInr = pincodeResult.shippingInr;
  const totalInr = Math.max(0, taxableSubtotalInr + gstInr + shippingInr);

  const upiUri = useMemo(() => {
    const params = new URLSearchParams({
      pa: storeSettings.upiId || '7028984796@upi',
      pn: storeSettings.storeName || 'SARI-KA',
      am: String(createdOrder ? createdOrder.totalInr : totalInr),
      cu: 'INR',
      tn: `POS Bill ${createdOrder ? createdOrder.invoiceNumber : 'COUNTER'}`,
    });
    return `upi://pay?${params.toString()}`;
  }, [storeSettings.upiId, storeSettings.storeName, createdOrder, totalInr]);

  const addProductToBill = (p: Product, chosenColor?: string, chosenSize?: string) => {
    if (p.stock <= 0) {
      setScanMessage(`Out of stock: ${p.name} (${p.sku})`);
      return;
    }
    const color = chosenColor || p.colors?.[0] || p.color || 'Heritage Dye';
    const size = chosenSize || p.sizes?.[0] || p.size || 'Free Size';
    const variantKey = `${p.id}__${color}__${size}`;

    setBillItems((prev) => {
      const idx = prev.findIndex((i) => (i.variantKey || i.productId) === variantKey);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          quantity: Math.min(p.stock, next[idx].quantity + 1),
        };
        return next;
      }
      return [
        ...prev,
        {
          variantKey,
          productId: p.id,
          sku: p.sku,
          name: p.name,
          category: p.category || 'Saree',
          weave: p.weave,
          color,
          size,
          priceInr: p.priceInr,
          quantity: 1,
          imageUrl: p.galleryImages?.[0] || p.imageUrl,
        },
      ];
    });
    setScanMessage(`Added to POS bill: ${p.name} (${p.sku}) · ₹${p.priceInr.toLocaleString('en-IN')}`);
  };

  const handleLookupBarcode = (code: string) => {
    const norm = code.trim().toLowerCase();
    if (!norm) return;
    const match = products.find(
      (p) => (p.barcode || '').trim().toLowerCase() === norm || p.sku.trim().toLowerCase() === norm
    );
    if (!match) {
      setScanMessage(`No product found for barcode/SKU "${code.trim()}".`);
      return;
    }
    addProductToBill(match);
    setBarcodeInput('');
  };

  const updateBillQty = (key: string, delta: number) => {
    setBillItems((prev) =>
      prev
        .map((item) =>
          (item.variantKey || item.productId) === key
            ? { ...item, quantity: item.quantity + delta }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleGenerateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (billItems.length === 0) {
      setErrorMsg('Add or scan at least one item before generating an invoice.');
      return;
    }
    const cleanPhone = phone.trim() || storeSettings.phone || '7028984796';
    const cleanAddr =
      shippingAddress.trim().length >= 5
        ? shippingAddress.trim()
        : 'Counter Billing, Jaystambh Chowk, Satna (M.P.) 485001';

    setSubmitting(true);
    setErrorMsg(null);
    setWaResult(null);

    const ts = Date.now();
    const orderId = `ord_${ts}_${Math.random().toString(36).slice(2, 6)}`;
    const orderNumber = `SK-${ts.toString().slice(-6)}`;
    const invoiceNumber = `INV-${ts.toString().slice(-6)}`;
    const trackingCode = `TRK_${ts.toString().slice(-6)}`;

    const orderDoc = {
      orderNumber,
      invoiceNumber,
      userId: user.uid,
      customerName: (customerName.trim() || 'Walk-In Customer').slice(0, 100),
      items: billItems.map((i) => ({
        productId: i.productId,
        sku: i.sku,
        name: i.name,
        ...(i.color ? { color: i.color } : {}),
        ...(i.size ? { size: i.size } : {}),
        quantity: i.quantity,
        unitPriceInr: i.priceInr,
      })),
      subtotalInr,
      ...(couponResolution.appliedCode && discountInr > 0
        ? {
            couponCode: couponResolution.appliedCode,
            discountInr,
          }
        : {}),
      gstInr,
      shippingInr,
      totalInr,
      paymentMethod,
      paymentStatus: markPaidNow ? ('PAID' as const) : ('PENDING' as const),
      ...(utrRef.trim() ? { utrRef: utrRef.trim().slice(0, 80) } : {}),
      orderStatus: 'PLACED' as const,
      deliveryType: pincodeResult.valid ? pincodeResult.rule.deliveryType : deliveryType,
      courierName: pincodeResult.valid
        ? pincodeResult.rule.courierName.slice(0, 80)
        : deliveryType === 'SATNA_LOCAL'
          ? 'SARI-KA Counter / Satna Local'
          : 'SARI-KA Courier',
      trackingCode,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const contactPayload: OrderPrivateContact = {
      userId: user.uid,
      phone: cleanPhone.slice(0, 24),
      email: (user.email || '').slice(0, 160),
      shippingAddress: cleanAddr.slice(0, 300),
    };

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'orders', orderId), orderDoc);
      batch.set(doc(db, 'orders', orderId, 'private', 'contact'), {
        ...contactPayload,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'publicTracking', trackingCode), {
        trackingCode,
        orderNumber,
        orderStatus: 'PLACED',
        deliveryType,
        courierName: orderDoc.courierName,
        locationLabel: 'SARI-KA Showroom Billing Desk, Jaystambh Chowk, Satna',
        driverLat: SATNA_STORE_COORDS.lat,
        driverLng: SATNA_STORE_COORDS.lng,
        destLat: SATNA_STORE_COORDS.lat + 0.014,
        destLng: SATNA_STORE_COORDS.lng + 0.014,
        etaMinutes: deliveryType === 'SATNA_LOCAL' ? 30 : 1440,
        updatedAt: serverTimestamp(),
      });

      const qtyByProductId = new Map<string, number>();
      billItems.forEach((item) => {
        qtyByProductId.set(
          item.productId,
          (qtyByProductId.get(item.productId) || 0) + item.quantity
        );
      });

      for (const [productId, totalQty] of qtyByProductId.entries()) {
        const prodSnap = await getDoc(doc(db, 'products', productId));
        if (prodSnap.exists()) {
          const currentStock = Number((prodSnap.data() as Product).stock || 0);
          batch.update(doc(db, 'products', productId), {
            stock: Math.max(0, currentStock - totalQty),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();

      const savedOrder: Order = { ...orderDoc, id: orderId };
      setCreatedOrder(savedOrder);
      setCreatedContact(contactPayload);
      setInvoiceMobile(phone.trim());
      setBillItems([]);
      setAppliedCouponCode('');
      setCouponEntry('');
      onNotify(`POS Invoice ${invoiceNumber} generated (${savedOrder.paymentStatus}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save POS invoice.');
      handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
    } finally {
      setSubmitting(false);
    }
  };

  const saveCreatedOrderPhone = async (nextPhone: string) => {
    if (!createdOrder) return;
    const cleanPhone = nextPhone.trim().slice(0, 24);
    if (cleanPhone.length < 6) return;
    const updatedContact: OrderPrivateContact = {
      userId: createdOrder.userId,
      phone: cleanPhone,
      email: createdContact?.email || user.email || '',
      shippingAddress:
        createdContact?.shippingAddress ||
        'Counter Billing, Jaystambh Chowk, Satna (M.P.) 485001',
    };
    try {
      await setDoc(doc(db, 'orders', createdOrder.id, 'private', 'contact'), {
        ...updatedContact,
        updatedAt: serverTimestamp(),
      });
      setCreatedContact(updatedContact);
      setInvoiceMobile(cleanPhone);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `orders/${createdOrder.id}/private/contact`);
    }
  };

  const handleSendCreatedPdfToMobile = async (preferShareSheet = false) => {
    if (!createdOrder) return;
    const targetNum = invoiceMobile.trim();
    if (!isValidIndianMobile(targetNum)) {
      setErrorMsg('Enter a valid 10-digit customer mobile number to send the PDF invoice.');
      return;
    }
    setSendingToMobile(true);
    setErrorMsg(null);
    try {
      await saveCreatedOrderPhone(targetNum);
      const effectiveContact: OrderPrivateContact = {
        userId: createdOrder.userId,
        phone: targetNum,
        email: createdContact?.email || user.email || '',
        shippingAddress:
          createdContact?.shippingAddress ||
          'Counter Billing, Jaystambh Chowk, Satna (M.P.) 485001',
      };
      const res = await sendInvoicePdfOnWhatsApp(
        createdOrder,
        storeSettings,
        targetNum,
        effectiveContact,
        { preferShareSheet }
      );
      if (res.mode !== 'cancelled') {
        setWaResult(res);
        onNotify(`PDF invoice prepared for +${res.targetPhone}.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send PDF invoice.');
    } finally {
      setSendingToMobile(false);
    }
  };

  const confirmCreatedOrderPayment = async () => {
    if (!createdOrder) return;
    try {
      await updateDoc(doc(db, 'orders', createdOrder.id), {
        paymentStatus: 'PAID',
        ...(utrRef.trim() ? { utrRef: utrRef.trim().slice(0, 80) } : {}),
        updatedAt: serverTimestamp(),
      });
      setCreatedOrder((prev) => (prev ? { ...prev, paymentStatus: 'PAID' } : null));
      onNotify(`Confirmed payment for ${createdOrder.invoiceNumber}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${createdOrder.id}`);
    }
  };

  return (
    <div className="space-y-4">
      {onOpenBillingDialog && (
        <div className="bg-[#0D1321] border border-[#1E293B] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#FF7A18]">
              Unified Billing Command Center
            </p>
            <h2 className="text-base font-bold text-white">
              Open All Separate Billing Options in One Single Dialog Box
            </h2>
            <p className="text-xs text-[#94A3B8]">
              Switch between Shop POS Billing, Pincode-Wise Delivery Rules, Invoices Ledger, GST/Quick UPI QR &amp; Reports without leaving the dialog.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenBillingDialog('pos')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#FF7A18] text-white text-xs font-bold hover:bg-[#EA6A0E]"
            >
              <Receipt className="w-3.5 h-3.5" />
              Open Full Billing Dialog
            </button>
            <button
              type="button"
              onClick={() => onOpenBillingDialog('pincode')}
              className="inline-flex items-center gap-1 px-3 py-2 bg-[#161F33] border border-[#334155] text-xs font-medium text-white hover:border-[#FF7A18]"
            >
              <MapPin className="w-3.5 h-3.5 text-[#FF7A18]" />
              Pincode Zones
            </button>
            <button
              type="button"
              onClick={() => onOpenBillingDialog('invoices')}
              className="px-3 py-2 bg-[#161F33] border border-[#334155] text-xs font-medium text-white hover:border-[#FF7A18]"
            >
              Invoices
            </button>
            <button
              type="button"
              onClick={() => onOpenBillingDialog('gst')}
              className="px-3 py-2 bg-[#161F33] border border-[#334155] text-xs font-medium text-white hover:border-[#FF7A18]"
            >
              GST / QR
            </button>
            <button
              type="button"
              onClick={() => onOpenBillingDialog('reports')}
              className="px-3 py-2 bg-[#161F33] border border-[#334155] text-xs font-medium text-white hover:border-[#FF7A18]"
            >
              Reports
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left: Barcode Scanner + Catalog Picker */}
      <div className="lg:col-span-7 bg-white border border-[#E5E0D8] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
              Desktop POS Counter Billing
            </h2>
            <p className="text-xs text-[#57534E]">
              Scan product barcode stickers or click items below to build a customer bill.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowScanner(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B]"
          >
            <ScanLine className="w-3.5 h-3.5" />
            Camera Barcode Scan
          </button>
        </div>

        {/* Barcode Gun Input + Search */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleLookupBarcode(barcodeInput);
            }}
            className="flex gap-1.5"
          >
            <input
              type="text"
              value={barcodeInput}
              onChange={(e) => setBarcodeInput(e.target.value)}
              placeholder="Scan barcode / SKU + Enter..."
              className="flex-1 px-3 py-2 border border-[#E5E0D8] text-xs font-mono focus:outline-none focus:border-[#8B1E24]"
            />
            <button
              type="submit"
              className="px-3 py-2 border border-[#1C1917] text-xs font-medium hover:bg-[#1C1917] hover:text-white"
            >
              Add
            </button>
          </form>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#78716C] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter catalog items..."
              className="w-full pl-8 pr-3 py-2 border border-[#E5E0D8] text-xs focus:outline-none focus:border-[#8B1E24]"
            />
          </div>
        </div>

        {/* Catalog Filter Strip */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(['All', ...STORE_CATALOG_CATEGORIES] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`px-3 py-1 text-xs font-medium border whitespace-nowrap ${
                categoryFilter === cat
                  ? 'bg-[#1C1917] text-white border-[#1C1917]'
                  : 'bg-[#FAF8F5] text-[#57534E] border-[#E5E0D8]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {scanMessage && (
          <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D8] text-xs text-[#1C1917]">
            {scanMessage}
          </div>
        )}

        {/* Compact Catalog Product Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[540px] overflow-y-auto pr-1">
          {filteredProducts.map((p) => (
            <div
              key={p.id}
              className="border border-[#E5E0D8] p-3 flex items-center justify-between gap-3 hover:border-[#8B1E24] transition-colors"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {p.imageUrl ? (
                  <img
                    src={p.imageUrl}
                    alt={p.name}
                    referrerPolicy="no-referrer"
                    className="w-11 h-11 object-cover border border-[#E5E0D8] shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 border border-[#E5E0D8] bg-[#FAF8F5] shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#1C1917] truncate">{p.name}</p>
                  <p className="text-[11px] text-[#78716C] truncate">
                    {p.category || 'Saree'} · <span className="font-mono">{p.sku}</span>
                  </p>
                  <p className="text-xs font-mono font-semibold text-[#8B1E24] tabular-nums">
                    ₹{p.priceInr.toLocaleString('en-IN')}{' '}
                    <span className="text-[10px] text-[#78716C] font-normal">
                      · Stock {p.stock}
                    </span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={p.stock <= 0}
                onClick={() => addProductToBill(p)}
                className="px-2.5 py-1.5 bg-[#8B1E24] text-white text-[11px] font-medium hover:bg-[#6E161B] disabled:bg-[#D6D3CD] shrink-0"
              >
                + Bill
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Right: Counter Bill Builder + Payment + PDF / WhatsApp */}
      <div className="lg:col-span-5 bg-white border border-[#E5E0D8] p-5 space-y-4">
        <div className="flex items-center justify-between border-b border-[#E5E0D8] pb-3">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-[#8B1E24]" />
            <h3 className="font-display text-xl font-semibold text-[#1C1917]">
              Counter Bill &amp; Tax Invoice
            </h3>
          </div>
          {billItems.length > 0 && (
            <button
              type="button"
              onClick={() => setBillItems([])}
              className="text-[11px] text-[#78716C] hover:text-[#B91C1C]"
            >
              Clear Items
            </button>
          )}
        </div>

        {errorMsg && (
          <div className="p-2.5 bg-[#FEF2F2] border border-[#FCA5A5] text-xs text-[#991B1B]">
            {errorMsg}
          </div>
        )}

        {/* Active Bill Items */}
        {billItems.length === 0 ? (
          <div className="p-4 bg-[#FAF8F5] border border-[#E5E0D8] text-xs text-[#57534E] text-center">
            No items in counter bill yet. Scan a barcode or click <strong>+ Bill</strong> on the left.
          </div>
        ) : (
          <div className="divide-y divide-[#E5E0D8] max-h-56 overflow-y-auto border border-[#E5E0D8] px-3">
            {billItems.map((item) => {
              const key = item.variantKey || item.productId;
              return (
                <div key={key} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-[#1C1917] truncate">{item.name}</p>
                    <p className="text-[10px] text-[#78716C] font-mono">
                      {item.sku} · {item.color} · {item.size}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => updateBillQty(key, -1)}
                      className="w-6 h-6 border border-[#E5E0D8] flex items-center justify-center"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="font-mono w-5 text-center tabular-nums">{item.quantity}</span>
                    <button
                      type="button"
                      onClick={() => updateBillQty(key, 1)}
                      className="w-6 h-6 border border-[#E5E0D8] flex items-center justify-center"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                    <span className="font-mono w-16 text-right tabular-nums font-medium">
                      ₹{(item.priceInr * item.quantity).toLocaleString('en-IN')}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateBillQty(key, -item.quantity)}
                      aria-label="Remove line"
                      className="p-1 text-[#78716C] hover:text-[#B91C1C]"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Customer & Payment Form */}
        <form onSubmit={(e) => void handleGenerateBill(e)} className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Customer Name"
              className="px-3 py-2 border border-[#E5E0D8] text-xs"
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="WhatsApp / Mobile"
              className="px-3 py-2 border border-[#E5E0D8] text-xs font-mono"
            />
          </div>
          <div className="p-2.5 bg-[#FAF8F5] border border-[#E5E0D8] space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#1C1917] flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-[#8B1E24]" />
                Pincode-Wise Delivery
              </span>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={pincode}
                onChange={(e) => {
                  const next = e.target.value.replace(/\D/g, '').slice(0, 6);
                  setPincode(next);
                  const lookup = resolvePincodeDelivery(next, subtotalInr, pincodeRules);
                  if (lookup.valid) setDeliveryType(lookup.rule.deliveryType);
                }}
                placeholder="485001"
                className="w-24 px-2 py-1 bg-white border border-[#E5E0D8] font-mono text-[11px] text-[#1C1917]"
              />
            </div>
            <p className="text-[11px] text-[#57534E] flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 truncate">
                <Truck className="w-3 h-3 text-[#8B1E24] shrink-0" />
                {pincodeResult.rule.zoneName} · {pincodeResult.rule.etaLabel}
              </span>
              <span className="font-mono font-semibold text-[#1C1917] shrink-0">
                {pincodeResult.rule.serviceable
                  ? shippingInr === 0
                    ? 'FREE'
                    : `₹${shippingInr}`
                  : 'N/A'}
              </span>
            </p>
          </div>

          <input
            type="text"
            value={shippingAddress}
            onChange={(e) => setShippingAddress(e.target.value)}
            placeholder="Billing / Delivery Address"
            className="w-full px-3 py-2 border border-[#E5E0D8] text-xs"
          />

          <div className="grid grid-cols-2 gap-2">
            <select
              value={deliveryType}
              onChange={(e) => setDeliveryType(e.target.value as DeliveryType)}
              className="px-3 py-2 border border-[#E5E0D8] bg-white text-xs"
            >
              <option value="SATNA_LOCAL">Store Pickup / Satna Local</option>
              <option value="COURIER">Courier Dispatch</option>
            </select>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
              className="px-3 py-2 border border-[#E5E0D8] bg-white text-xs"
            >
              <option value="UPI_QR">UPI QR Code</option>
              <option value="QR_SCAN">QR Scan Pay</option>
              <option value="CASH">Cash Counter</option>
              <option value="CARD">Card / POS</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="inline-flex items-center gap-2 text-[#1C1917]">
              <input
                type="checkbox"
                checked={markPaidNow}
                onChange={(e) => setMarkPaidNow(e.target.checked)}
              />
              Mark Paid immediately
            </label>
            <input
              type="text"
              value={utrRef}
              onChange={(e) => setUtrRef(e.target.value)}
              placeholder="UTR / Ref (Optional)"
              className="w-36 px-2.5 py-1 border border-[#E5E0D8] text-[11px] font-mono"
            />
          </div>

          {/* Live UPI QR Preview for Counter */}
          {(paymentMethod === 'UPI_QR' || paymentMethod === 'QR_SCAN') && totalInr > 0 && (
            <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D8] flex items-center gap-3">
              <div className="p-1.5 bg-white border border-[#E5E0D8]">
                <QRCodeSVG value={upiUri} size={68} level="M" />
              </div>
              <div className="text-[11px] text-[#57534E] space-y-0.5">
                <p className="font-semibold text-[#1C1917] flex items-center gap-1">
                  <QrCode className="w-3 h-3 text-[#8B1E24]" />
                  Counter UPI QR · ₹{totalInr.toLocaleString('en-IN')}
                </p>
                <p className="font-mono">{storeSettings.upiId}</p>
              </div>
            </div>
          )}

          {/* Coupon Discount Selector for POS Counter Bill */}
          <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D8] space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#1C1917] flex items-center gap-1">
                <Tag className="w-3.5 h-3.5 text-[#8B1E24]" />
                Purchase Order Coupon
              </span>
              {discountInr > 0 && couponResolution.appliedCode && (
                <button
                  type="button"
                  onClick={() => {
                    setAppliedCouponCode('');
                    setCouponEntry('');
                  }}
                  className="text-[11px] font-medium text-[#8B1E24] underline"
                >
                  Remove {couponResolution.appliedCode}
                </button>
              )}
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={couponEntry}
                onChange={(e) => setCouponEntry(e.target.value.toUpperCase())}
                placeholder="SARIKA200 / SARIKA500"
                className="flex-1 px-2.5 py-1.5 bg-white border border-[#E5E0D8] text-xs font-mono uppercase"
              />
              <button
                type="button"
                onClick={() => setAppliedCouponCode(couponEntry.trim())}
                className="px-3 py-1.5 border border-[#1C1917] bg-white text-[#1C1917] font-medium hover:bg-[#1C1917] hover:text-white"
              >
                Apply
              </button>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {COUPON_TIERS.map((tier) => {
                const isEligible = subtotalInr >= tier.minPurchaseInr;
                const isApplied =
                  couponResolution.appliedCode === tier.code && discountInr > 0;
                return (
                  <button
                    key={tier.code}
                    type="button"
                    disabled={!isEligible && !isApplied}
                    onClick={() => {
                      if (isApplied) {
                        setAppliedCouponCode('');
                        setCouponEntry('');
                      } else if (isEligible) {
                        setAppliedCouponCode(tier.code);
                        setCouponEntry(tier.code);
                      }
                    }}
                    className={`px-2.5 py-1.5 border text-left text-[11px] ${
                      isApplied
                        ? 'border-[#166534] bg-[#F0FDF4] text-[#166534] font-semibold'
                        : isEligible
                          ? 'border-[#E5E0D8] bg-white text-[#1C1917] hover:border-[#8B1E24]'
                          : 'border-[#E5E0D8] bg-white/60 text-[#78716C] opacity-70 cursor-not-allowed'
                    }`}
                  >
                    <span className="font-mono font-semibold">{tier.code}</span> ·{' '}
                    {isApplied ? 'Applied ✓' : tier.title}
                  </button>
                );
              })}
            </div>
            {couponResolution.message && (
              <p
                className={`text-[11px] ${
                  couponResolution.eligible && discountInr > 0
                    ? 'text-[#166534]'
                    : 'text-[#991B1B]'
                }`}
              >
                {couponResolution.message}
              </p>
            )}
          </div>

          {/* Totals & GST Toggle */}
          <div className="p-3 bg-[#FAF8F5] border border-[#E5E0D8] space-y-1 text-xs tabular-nums">
            <div className="flex justify-between text-[#57534E]">
              <span>Subtotal</span>
              <span className="font-mono">₹{subtotalInr.toLocaleString('en-IN')}</span>
            </div>
            {discountInr > 0 && (
              <div className="flex justify-between text-[#166534] font-medium">
                <span>Coupon ({couponResolution.appliedCode})</span>
                <span className="font-mono">-₹{discountInr.toLocaleString('en-IN')}</span>
              </div>
            )}
            <div className="flex justify-between items-center text-[#57534E]">
              <span>
                {includeGst ? 'Handloom GST (5%)' : 'GST (0%)'}{' '}
                <button
                  type="button"
                  onClick={() => setIncludeGst((p) => !p)}
                  className="text-[#8B1E24] underline ml-1"
                >
                  {includeGst ? 'Remove' : 'Add 5%'}
                </button>
              </span>
              <span className="font-mono">₹{gstInr.toLocaleString('en-IN')}</span>
            </div>
            <div className="flex justify-between font-semibold text-sm text-[#1C1917] pt-1.5 border-t border-[#E5E0D8]">
              <span>Bill Total</span>
              <span className="font-mono text-[#8B1E24]">₹{totalInr.toLocaleString('en-IN')}</span>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || billItems.length === 0}
            className="w-full py-2.5 bg-[#8B1E24] text-white text-xs font-medium hover:bg-[#6E161B] disabled:bg-[#D6D3CD] flex items-center justify-center gap-1.5"
          >
            {paymentMethod === 'CASH' ? (
              <Banknote className="w-3.5 h-3.5" />
            ) : (
              <CreditCard className="w-3.5 h-3.5" />
            )}
            {submitting
              ? 'Generating Invoice...'
              : markPaidNow
                ? 'Complete Paid POS Invoice'
                : 'Generate Invoice (Pending Payment)'}
          </button>
        </form>

        {/* Latest Created POS Invoice Actions */}
        {createdOrder && (
          <div className="p-4 bg-[#F0FDF4] border border-[#BBF7D0] space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#166534] flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {createdOrder.invoiceNumber} · {createdOrder.paymentStatus}
              </span>
              <span className="font-mono font-bold text-[#1C1917]">
                ₹{createdOrder.totalInr.toLocaleString('en-IN')}
              </span>
            </div>

            {/* Direct Customer Mobile Send Bar */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-medium text-[#166534]">
                Send PDF Invoice Directly to Customer Mobile (+91)
              </label>
              <div className="flex gap-1.5">
                <input
                  type="tel"
                  value={invoiceMobile}
                  onChange={(e) => setInvoiceMobile(e.target.value)}
                  placeholder="Enter 10-digit customer mobile"
                  className="flex-1 px-2.5 py-1.5 bg-white border border-[#BBF7D0] text-xs font-mono text-[#1C1917] focus:outline-none focus:border-[#166534]"
                />
                <button
                  type="button"
                  disabled={sendingToMobile}
                  onClick={() => void handleSendCreatedPdfToMobile(false)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#166534] text-white font-medium hover:bg-[#14532D] disabled:opacity-60 whitespace-nowrap"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  {sendingToMobile ? 'Sending...' : 'Send PDF'}
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {createdOrder.paymentStatus === 'PENDING' && (
                <button
                  type="button"
                  onClick={() => void confirmCreatedOrderPayment()}
                  className="px-2.5 py-1.5 bg-[#8B1E24] text-white font-medium"
                >
                  Confirm Payment
                </button>
              )}
              <button
                type="button"
                disabled={sendingToMobile}
                onClick={() => void handleSendCreatedPdfToMobile(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#166534] text-[#166534] font-medium"
              >
                <Share2 className="w-3 h-3" />
                Share PDF
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { blob, fileName } = await generateInvoicePdf(
                    createdOrder,
                    storeSettings,
                    createdContact
                  );
                  downloadPdfBlob(blob, fileName);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#166534] text-[#166534] font-medium"
              >
                <FileDown className="w-3 h-3" />
                Download PDF
              </button>
              <button
                type="button"
                onClick={() => setShowInvoiceModal(true)}
                className="px-2.5 py-1.5 bg-white border border-[#E5E0D8] text-[#1C1917]"
              >
                Preview
              </button>
            </div>
            {waResult && (
              <div className="pt-1.5 border-t border-[#BBF7D0] space-y-1.5 text-[11px] text-[#166534]">
                <p>
                  {waResult.pdfUrl
                    ? `PDF "${waResult.fileName}" ready with direct mobile link for +${waResult.targetPhone}.`
                    : `Downloaded ${waResult.fileName} for +${waResult.targetPhone}.`}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={waResult.waChatUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#166534] text-white font-medium"
                  >
                    <MessageCircle className="w-3 h-3" />
                    Open WhatsApp (+{waResult.targetPhone})
                  </a>
                  <a
                    href={waResult.smsUrl}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-[#166534] text-[#166534] font-medium"
                  >
                    <Smartphone className="w-3 h-3" />
                    SMS Link
                  </a>
                  {waResult.pdfUrl && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(waResult.pdfUrl!);
                          onNotify('Copied direct PDF link.');
                        } catch {
                          onNotify(`PDF Link: ${waResult.pdfUrl}`);
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 bg-white border border-[#166534] text-[#166534]"
                    >
                      <Copy className="w-3 h-3" />
                      Copy Link
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {showScanner && (
        <BarcodeScannerModal
          title="Scan Product Barcode for Counter Billing"
          subtitle="Scan product sticker using camera or USB barcode scanner to add directly to bill."
          submitLabel="Add to Bill"
          onDetected={(code) => {
            setShowScanner(false);
            handleLookupBarcode(code);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}

      {showInvoiceModal && createdOrder && (
        <InvoiceModal
          order={createdOrder}
          contact={createdContact}
          storeSettings={storeSettings}
          onSaveCustomerPhone={saveCreatedOrderPhone}
          onConfirmPayment={
            createdOrder.paymentStatus === 'PENDING'
              ? async () => {
                  await confirmCreatedOrderPayment();
                  setShowInvoiceModal(false);
                }
              : undefined
          }
          onClose={() => setShowInvoiceModal(false)}
        />
      )}
      </div>
    </div>
  );
};
