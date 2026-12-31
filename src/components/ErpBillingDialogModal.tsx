import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Banknote,
  Calculator,
  CheckCircle2,
  CreditCard,
  FileDown,
  FileSpreadsheet,
  FileText,
  MapPin,
  MessageCircle,
  Minus,
  Pencil,
  Plus,
  QrCode,
  Receipt,
  ScanLine,
  Search,
  Share2,
  Tag,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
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
import { BarcodeScannerModal } from './BarcodeWidget';
import { InvoiceModal } from './InvoiceModal';
import { downloadPdfBlob, generateInvoicePdf } from '../utils/pdfInvoice';
import {
  isValidIndianMobile,
  readDefaultGstEnabled,
  saveDefaultGstEnabled,
  sendInvoicePdfOnWhatsApp,
  type WhatsAppPdfSendResult,
} from '../utils/whatsappInvoice';
import { COUPON_TIERS, resolveCouponApplication } from '../utils/coupons';
import {
  DEFAULT_PINCODE_RULES,
  isValidIndianPincode,
  isValidPincodePrefix,
  resolvePincodeDelivery,
} from '../utils/pincodeDelivery';
import {
  buildSalesReportSummary,
  downloadSalesReportCsv,
  downloadSalesReportPdf,
  toLocalDateKey,
  toLocalMonthKey,
} from '../utils/salesReports';

export type BillingDialogTab = 'pos' | 'pincode' | 'invoices' | 'gst' | 'reports';

interface ErpBillingDialogModalProps {
  open: boolean;
  initialTab?: BillingDialogTab;
  user: User;
  isFullAdmin: boolean;
  products: Product[];
  orders: Order[];
  storeSettings: StoreSettings;
  pincodeRules: PincodeDeliveryRule[];
  onClose: () => void;
  onNotify: (msg: string) => void;
}

const EMPTY_RULE_FORM = {
  id: '',
  pincodePrefix: '',
  zoneName: '',
  deliveryType: 'COURIER' as DeliveryType,
  courierName: 'Delhivery Express',
  chargeInr: '80',
  freeAboveInr: '5000',
  etaLabel: '2–3 Business Days',
  etaMinutes: '2880',
  codAvailable: true,
  serviceable: true,
  createdAt: null as unknown,
};

export const ErpBillingDialogModal: React.FC<ErpBillingDialogModalProps> = ({
  open,
  initialTab = 'pos',
  user,
  isFullAdmin,
  products,
  orders,
  storeSettings,
  pincodeRules,
  onClose,
  onNotify,
}) => {
  const [tab, setTab] = useState<BillingDialogTab>(initialTab);

  // Sync initial tab when reopened
  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  // Escape key close
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  // ---------- 1. Shop Billing (POS) State ----------
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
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
  const [deliveryOverride, setDeliveryOverride] = useState<DeliveryType | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('UPI_QR');
  const [markPaidNow, setMarkPaidNow] = useState(true);
  const [utrRef, setUtrRef] = useState('');
  const [includeGst, setIncludeGst] = useState<boolean>(readDefaultGstEnabled);
  const [appliedCouponCode, setAppliedCouponCode] = useState('');
  const [couponEntry, setCouponEntry] = useState('');
  const [submittingBill, setSubmittingBill] = useState(false);
  const [billError, setBillError] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);
  const [createdContact, setCreatedContact] = useState<OrderPrivateContact | null>(null);
  const [invoiceMobile, setInvoiceMobile] = useState('');
  const [sendingPdf, setSendingPdf] = useState(false);
  const [waResult, setWaResult] = useState<WhatsAppPdfSendResult | null>(null);
  const [previewOrder, setPreviewOrder] = useState<Order | null>(null);
  const [previewContact, setPreviewContact] = useState<OrderPrivateContact | null>(null);

  // ---------- 2. Pincode Delivery Manager State ----------
  const [testPincode, setTestPincode] = useState('485001');
  const [testAmount, setTestAmount] = useState('2500');
  const [ruleForm, setRuleForm] = useState(EMPTY_RULE_FORM);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [savingRule, setSavingRule] = useState(false);
  const [seedingRules, setSeedingRules] = useState(false);

  // ---------- 3. Invoices Ledger State ----------
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceFilter, setInvoiceFilter] = useState<'ALL' | 'PAID' | 'PENDING' | 'SATNA_LOCAL' | 'COURIER'>('ALL');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  // ---------- 4. GST Calculator & Quick UPI QR State ----------
  const [defaultGstPref, setDefaultGstPref] = useState<boolean>(readDefaultGstEnabled);
  const [gstCalcAmount, setGstCalcAmount] = useState('5000');
  const [gstCalcRate, setGstCalcRate] = useState(5);
  const [gstCalcMode, setGstCalcMode] = useState<'exclusive' | 'inclusive'>('exclusive');
  const [quickQrAmount, setQuickQrAmount] = useState('1500');
  const [quickQrNote, setQuickQrNote] = useState('Counter Sale');

  // ---------- 5. Daily & Monthly Reports State ----------
  const today = useMemo(() => new Date(), []);
  const [dailyDate, setDailyDate] = useState(() => toLocalDateKey(today));
  const [monthlyMonth, setMonthlyMonth] = useState(() => toLocalMonthKey(today));

  // ---------- Computed Totals (POS + Pincode) ----------
  const activeRules = pincodeRules.length > 0 ? pincodeRules : DEFAULT_PINCODE_RULES;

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
  const pincodeResult = useMemo(
    () => resolvePincodeDelivery(pincode, subtotalInr, activeRules),
    [pincode, subtotalInr, activeRules]
  );
  const deliveryType: DeliveryType = deliveryOverride || pincodeResult.rule.deliveryType;
  const couponResolution = useMemo(
    () => resolveCouponApplication(subtotalInr, appliedCouponCode),
    [subtotalInr, appliedCouponCode]
  );
  const discountInr = couponResolution.discountInr;
  const taxableSubtotalInr = Math.max(0, subtotalInr - discountInr);
  const gstInr = includeGst ? Math.round(taxableSubtotalInr * 0.05) : 0;
  const shippingInr = pincodeResult.shippingInr;
  const totalInr = Math.max(0, taxableSubtotalInr + gstInr + shippingInr);

  const posUpiUri = useMemo(() => {
    const params = new URLSearchParams({
      pa: storeSettings.upiId || '7028984796@upi',
      pn: storeSettings.storeName || 'SARI-KA',
      am: String(createdOrder ? createdOrder.totalInr : totalInr),
      cu: 'INR',
      tn: `POS Bill ${createdOrder ? createdOrder.invoiceNumber : 'COUNTER'}`,
    });
    return `upi://pay?${params.toString()}`;
  }, [storeSettings.upiId, storeSettings.storeName, createdOrder, totalInr]);

  const standaloneUpiUri = useMemo(() => {
    const amt = Math.max(0, Number(quickQrAmount) || 0);
    const params = new URLSearchParams({
      pa: storeSettings.upiId || '7028984796@upi',
      pn: storeSettings.storeName || 'SARI-KA',
      ...(amt > 0 ? { am: String(Math.round(amt)) } : {}),
      cu: 'INR',
      tn: quickQrNote.trim().slice(0, 40) || 'Counter Sale',
    });
    return `upi://pay?${params.toString()}`;
  }, [storeSettings.upiId, storeSettings.storeName, quickQrAmount, quickQrNote]);

  const gstCalcBreakdown = useMemo(() => {
    const raw = Math.max(0, Number(gstCalcAmount) || 0);
    const rate = gstCalcRate / 100;
    if (gstCalcMode === 'exclusive') {
      const tax = Math.round(raw * rate);
      return { base: Math.round(raw), tax, total: Math.round(raw + tax) };
    }
    const base = Math.round(raw / (1 + rate));
    return { base, tax: Math.round(raw - base), total: Math.round(raw) };
  }, [gstCalcAmount, gstCalcRate, gstCalcMode]);

  const testLookup = useMemo(
    () => resolvePincodeDelivery(testPincode, Math.max(0, Number(testAmount) || 0), activeRules),
    [testPincode, testAmount, activeRules]
  );

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    return orders.filter((o) => {
      if (invoiceFilter === 'PAID' && o.paymentStatus !== 'PAID') return false;
      if (invoiceFilter === 'PENDING' && o.paymentStatus !== 'PENDING') return false;
      if (invoiceFilter === 'SATNA_LOCAL' && o.deliveryType !== 'SATNA_LOCAL') return false;
      if (invoiceFilter === 'COURIER' && o.deliveryType !== 'COURIER') return false;
      if (!q) return true;
      return (
        o.invoiceNumber.toLowerCase().includes(q) ||
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        (o.courierName || '').toLowerCase().includes(q)
      );
    });
  }, [orders, invoiceSearch, invoiceFilter]);

  const dailySummary = useMemo(
    () => buildSalesReportSummary(orders, 'daily', dailyDate),
    [orders, dailyDate]
  );
  const monthlySummary = useMemo(
    () => buildSalesReportSummary(orders, 'monthly', monthlyMonth),
    [orders, monthlyMonth]
  );

  const billingSummaryStats = useMemo(() => {
    const paid = orders.filter((o) => o.paymentStatus === 'PAID');
    const pending = orders.filter((o) => o.paymentStatus === 'PENDING');
    return {
      totalBills: orders.length,
      collected: paid.reduce((s, o) => s + (o.totalInr || 0), 0),
      pending: pending.reduce((s, o) => s + (o.totalInr || 0), 0),
      pendingCount: pending.length,
    };
  }, [orders]);

  if (!open) return null;

  // ---------- Handlers: POS Billing ----------
  const addProductToBill = (p: Product) => {
    if (p.stock <= 0) {
      setScanMessage(`Out of stock: ${p.name} (${p.sku})`);
      return;
    }
    const color = p.colors?.[0] || p.color || 'Heritage Dye';
    const size = p.sizes?.[0] || p.size || 'Free Size';
    const variantKey = `${p.id}__${color}__${size}`;

    setBillItems((prev) => {
      const idx = prev.findIndex((i) => (i.variantKey || i.productId) === variantKey);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: Math.min(p.stock, next[idx].quantity + 1) };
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
    setScanMessage(`Added: ${p.name} (${p.sku}) · ₹${p.priceInr.toLocaleString('en-IN')}`);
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
      setBillError('Add or scan at least one product to generate a bill.');
      return;
    }
    if (!pincodeResult.rule.serviceable) {
      setBillError(`Pincode ${pincode} is currently marked non-serviceable. Update it in Pincode Delivery tab or change pincode.`);
      return;
    }
    if (paymentMethod === 'COD' && !pincodeResult.rule.codAvailable) {
      setBillError(`Cash on Delivery is disabled for pincode ${pincode} (${pincodeResult.rule.zoneName}). Choose UPI QR, Card, or Cash Counter.`);
      return;
    }

    const cleanPhone = phone.trim() || storeSettings.phone || '7028984796';
    const baseAddr =
      shippingAddress.trim().length >= 5
        ? shippingAddress.trim()
        : 'Counter Billing, Jaystambh Chowk, Satna (M.P.)';
    const cleanAddr =
      pincodeResult.valid && !baseAddr.includes(pincodeResult.pincode)
        ? `${baseAddr} - ${pincodeResult.pincode}`
        : baseAddr;

    setSubmittingBill(true);
    setBillError(null);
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
        ? { couponCode: couponResolution.appliedCode, discountInr }
        : {}),
      gstInr,
      shippingInr,
      totalInr,
      paymentMethod,
      paymentStatus: markPaidNow ? ('PAID' as const) : ('PENDING' as const),
      ...(utrRef.trim() ? { utrRef: utrRef.trim().slice(0, 80) } : {}),
      orderStatus: 'PLACED' as const,
      deliveryType,
      courierName: pincodeResult.rule.courierName.slice(0, 80),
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
        locationLabel: pincodeResult.valid
          ? `${pincodeResult.rule.zoneName} (PIN ${pincodeResult.pincode})`
          : 'SARI-KA Showroom Billing Desk, Jaystambh Chowk, Satna',
        driverLat: SATNA_STORE_COORDS.lat,
        driverLng: SATNA_STORE_COORDS.lng,
        destLat: SATNA_STORE_COORDS.lat + (deliveryType === 'SATNA_LOCAL' ? 0.014 : 0.035),
        destLng: SATNA_STORE_COORDS.lng + (deliveryType === 'SATNA_LOCAL' ? 0.014 : -0.025),
        etaMinutes: Math.max(15, Number(pincodeResult.rule.etaMinutes) || 60),
        updatedAt: serverTimestamp(),
      });

      const qtyByProductId = new Map<string, number>();
      billItems.forEach((item) => {
        qtyByProductId.set(item.productId, (qtyByProductId.get(item.productId) || 0) + item.quantity);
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
      setDeliveryOverride(null);
      onNotify(`Invoice ${invoiceNumber} saved (${pincodeResult.rule.zoneName} · ₹${totalInr.toLocaleString('en-IN')}).`);
    } catch (err) {
      setBillError(err instanceof Error ? err.message : 'Unable to save invoice.');
      handleFirestoreError(err, OperationType.WRITE, `orders/${orderId}`);
    } finally {
      setSubmittingBill(false);
    }
  };

  const handleSendCreatedPdf = async (preferShareSheet = false) => {
    if (!createdOrder) return;
    const targetNum = invoiceMobile.trim();
    if (!isValidIndianMobile(targetNum)) {
      setBillError('Enter a valid 10-digit customer mobile number to send PDF.');
      return;
    }
    setSendingPdf(true);
    setBillError(null);
    try {
      const effectiveContact: OrderPrivateContact = {
        userId: createdOrder.userId,
        phone: targetNum.slice(0, 24),
        email: createdContact?.email || user.email || '',
        shippingAddress: createdContact?.shippingAddress || shippingAddress,
      };
      await setDoc(doc(db, 'orders', createdOrder.id, 'private', 'contact'), {
        ...effectiveContact,
        updatedAt: serverTimestamp(),
      });
      setCreatedContact(effectiveContact);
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
      setBillError(err instanceof Error ? err.message : 'Failed to prepare PDF invoice.');
    } finally {
      setSendingPdf(false);
    }
  };

  // ---------- Handlers: Pincode Delivery CRUD ----------
  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPrefix = ruleForm.pincodePrefix.trim();
    if (!isValidPincodePrefix(cleanPrefix)) {
      onNotify('Enter a valid Indian pincode (e.g. 485001), prefix (e.g. 485), or * for Pan-India.');
      return;
    }
    const cleanZone = ruleForm.zoneName.trim();
    if (cleanZone.length < 2) {
      onNotify('Enter a delivery zone name (min 2 characters).');
      return;
    }
    const cleanCourier = ruleForm.courierName.trim();
    if (cleanCourier.length < 2) {
      onNotify('Enter a courier / rider partner name.');
      return;
    }

    const ruleId =
      editingRuleId ||
      `pin_${cleanPrefix === '*' ? 'all_india' : cleanPrefix}_${Date.now().toString(36).slice(-4)}`;

    const payload = {
      pincodePrefix: cleanPrefix,
      zoneName: cleanZone.slice(0, 80),
      deliveryType: ruleForm.deliveryType,
      courierName: cleanCourier.slice(0, 80),
      chargeInr: Math.max(0, Math.min(5000, Number(ruleForm.chargeInr) || 0)),
      freeAboveInr: Math.max(0, Math.min(500000, Number(ruleForm.freeAboveInr) || 0)),
      etaLabel: (ruleForm.etaLabel.trim() || '2–4 Business Days').slice(0, 60),
      etaMinutes: Math.max(10, Math.min(43200, Math.round(Number(ruleForm.etaMinutes) || 1440))),
      codAvailable: ruleForm.codAvailable,
      serviceable: ruleForm.serviceable,
      createdAt: editingRuleId && ruleForm.createdAt ? ruleForm.createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    setSavingRule(true);
    try {
      await setDoc(doc(db, 'pincodeDeliveryRules', ruleId), payload);
      setRuleForm(EMPTY_RULE_FORM);
      setEditingRuleId(null);
      onNotify(
        editingRuleId
          ? `Updated pincode rule ${cleanPrefix} (${cleanZone}).`
          : `Added pincode delivery zone ${cleanPrefix} (${cleanZone}).`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `pincodeDeliveryRules/${ruleId}`);
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRuleField = async (
    rule: PincodeDeliveryRule,
    field: 'serviceable' | 'codAvailable'
  ) => {
    try {
      await updateDoc(doc(db, 'pincodeDeliveryRules', rule.id), {
        [field]: !rule[field],
        updatedAt: serverTimestamp(),
      });
      onNotify(
        `${rule.pincodePrefix} (${rule.zoneName}) ${field === 'serviceable' ? 'serviceability' : 'COD'} updated.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `pincodeDeliveryRules/${rule.id}`);
    }
  };

  const handleDeleteRule = async (rule: PincodeDeliveryRule) => {
    if (!isFullAdmin) {
      onNotify('Only Full Administrators can delete delivery zones.');
      return;
    }
    try {
      await deleteDoc(doc(db, 'pincodeDeliveryRules', rule.id));
      onNotify(`Removed pincode rule ${rule.pincodePrefix}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `pincodeDeliveryRules/${rule.id}`);
    }
  };

  const handleSeedDefaultRules = async () => {
    setSeedingRules(true);
    try {
      const batch = writeBatch(db);
      DEFAULT_PINCODE_RULES.forEach((rule) => {
        const { id, ...rest } = rule;
        batch.set(doc(db, 'pincodeDeliveryRules', id), {
          ...rest,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      onNotify(`Loaded ${DEFAULT_PINCODE_RULES.length} default Satna & Pan-India pincode zones.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'pincodeDeliveryRules');
    } finally {
      setSeedingRules(false);
    }
  };

  // ---------- Handlers: Invoices Ledger ----------
  const handleMarkOrderPaid = async (order: Order) => {
    setBusyOrderId(order.id);
    try {
      await updateDoc(doc(db, 'orders', order.id), {
        paymentStatus: 'PAID',
        updatedAt: serverTimestamp(),
      });
      onNotify(`Marked ${order.invoiceNumber} as PAID.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleOpenPreviewOrder = async (order: Order) => {
    setBusyOrderId(order.id);
    try {
      const snap = await getDoc(doc(db, 'orders', order.id, 'private', 'contact'));
      setPreviewContact(snap.exists() ? (snap.data() as OrderPrivateContact) : null);
      setPreviewOrder(order);
    } catch {
      setPreviewContact(null);
      setPreviewOrder(order);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleDownloadLedgerPdf = async (order: Order) => {
    setBusyOrderId(order.id);
    try {
      const snap = await getDoc(doc(db, 'orders', order.id, 'private', 'contact'));
      const contact = snap.exists() ? (snap.data() as OrderPrivateContact) : null;
      const { blob, fileName } = await generateInvoicePdf(order, storeSettings, contact);
      downloadPdfBlob(blob, fileName);
      onNotify(`Downloaded ${fileName}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to generate PDF.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleSendLedgerWhatsApp = async (order: Order) => {
    setBusyOrderId(order.id);
    try {
      const snap = await getDoc(doc(db, 'orders', order.id, 'private', 'contact'));
      const contact = snap.exists() ? (snap.data() as OrderPrivateContact) : null;
      if (!contact?.phone || !isValidIndianMobile(contact.phone)) {
        setPreviewContact(contact);
        setPreviewOrder(order);
        onNotify('Enter customer 10-digit mobile number to send PDF.');
        return;
      }
      const res = await sendInvoicePdfOnWhatsApp(order, storeSettings, contact.phone, contact);
      if (res.mode !== 'cancelled') {
        onNotify(`PDF prepared for +${res.targetPhone}.`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to send WhatsApp PDF.');
    } finally {
      setBusyOrderId(null);
    }
  };

  const dialogTabs: Array<{
    id: BillingDialogTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }> = [
    { id: 'pos', label: 'Shop Billing (POS)', icon: CreditCard, badge: billItems.length ? `${billItems.length}` : undefined },
    { id: 'pincode', label: 'Pincode Delivery', icon: MapPin, badge: `${activeRules.length}` },
    { id: 'invoices', label: 'Invoices Ledger', icon: Receipt, badge: billingSummaryStats.pendingCount ? `${billingSummaryStats.pendingCount} due` : undefined },
    { id: 'gst', label: 'GST & Quick UPI QR', icon: Calculator },
    { id: 'reports', label: 'Sales Reports', icon: FileSpreadsheet },
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-labelledby="erp-billing-dialog-title"
    >
      <div className="w-full max-w-[1380px] h-[94vh] bg-[#070B14] border border-[#1E293B] flex flex-col shadow-2xl overflow-hidden text-white">
        {/* Top Command Header */}
        <div className="bg-[#0D1321] border-b border-[#1E293B] px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 bg-[#FF7A18] text-white flex items-center justify-center shrink-0 rounded-sm">
              <Receipt className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="erp-billing-dialog-title"
                className="text-sm sm:text-base font-bold tracking-wide text-white uppercase truncate"
              >
                {storeSettings.storeName || 'SARI-KA'} — All-in-One ERP Billing Dashboard
              </h2>
              <p className="text-[11px] text-[#94A3B8] truncate">
                Shop POS Billing · Pincode-Wise Delivery · GST Invoices · Quick UPI QR · Daily &amp; Monthly Reports
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden md:flex items-center gap-3 text-[11px] font-mono bg-[#101726] border border-[#1E293B] px-3 py-1.5">
              <span className="text-[#94A3B8]">
                Bills <strong className="text-white">{billingSummaryStats.totalBills}</strong>
              </span>
              <span className="text-[#1E293B]">|</span>
              <span className="text-[#4ADE80]">
                Paid ₹{Math.round(billingSummaryStats.collected).toLocaleString('en-IN')}
              </span>
              <span className="text-[#1E293B]">|</span>
              <span className="text-[#FBBF24]">
                Due ₹{Math.round(billingSummaryStats.pending).toLocaleString('en-IN')}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close ERP billing dialog"
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#161F33] border border-[#334155] text-xs font-medium text-[#CBD5E1] hover:text-white hover:border-[#FF7A18]"
            >
              <X className="w-4 h-4" />
              Close
            </button>
          </div>
        </div>

        {/* Unified Section Tab Bar */}
        <div className="bg-[#0D1321] border-b border-[#1E293B] px-3 sm:px-6 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {dialogTabs.map(({ id, label, icon: Icon, badge }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-sm whitespace-nowrap shrink-0 transition-colors border ${
                tab === id
                  ? 'bg-[#FF7A18] text-white border-[#FF7A18]'
                  : 'bg-[#101726] text-[#94A3B8] border-[#1E293B] hover:text-white hover:border-[#334155]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
              {badge && (
                <span
                  className={`px-1.5 py-0.5 text-[10px] font-mono rounded-sm ${
                    tab === id ? 'bg-black/25 text-white' : 'bg-[#1E293B] text-[#E2E8F0]'
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* Scrollable Content Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4">
          {/* ============ TAB 1: SHOP BILLING (POS) WITH PINCODE DELIVERY ============ */}
          {tab === 'pos' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left: Catalog + Barcode Scanner */}
              <div className="lg:col-span-7 bg-[#0D1321] border border-[#1E293B] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-white uppercase tracking-wide">
                      Shop Billing Catalog &amp; Barcode Gun
                    </h3>
                    <p className="text-[11px] text-[#94A3B8]">
                      Scan barcode sticker or tap + Bill to add items to the active invoice.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowScanner(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FF7A18] text-white text-xs font-semibold hover:bg-[#EA6A0E]"
                  >
                    <ScanLine className="w-3.5 h-3.5" />
                    Camera Scan
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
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
                      className="flex-1 px-3 py-2 bg-[#101726] border border-[#1E293B] text-xs font-mono text-white placeholder-[#64748B] focus:outline-none focus:border-[#FF7A18]"
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 bg-[#161F33] border border-[#334155] text-xs font-medium text-white hover:border-[#FF7A18]"
                    >
                      Add
                    </button>
                  </form>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search saree, lehenga, SKU..."
                      className="w-full pl-8 pr-3 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white placeholder-[#64748B] focus:outline-none focus:border-[#FF7A18]"
                    />
                  </div>
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {(['All', ...STORE_CATALOG_CATEGORIES] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-2.5 py-1 text-[11px] font-medium border whitespace-nowrap ${
                        categoryFilter === cat
                          ? 'bg-[#FF7A18] text-white border-[#FF7A18]'
                          : 'bg-[#101726] text-[#94A3B8] border-[#1E293B]'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>

                {scanMessage && (
                  <div className="p-2 bg-[#101726] border border-[#FF7A18]/40 text-xs text-[#FDBA74]">
                    {scanMessage}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-[520px] overflow-y-auto pr-1">
                  {filteredProducts.map((p) => (
                    <div
                      key={p.id}
                      className="bg-[#101726] border border-[#1E293B] p-2.5 flex items-center justify-between gap-2.5 hover:border-[#FF7A18] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {p.imageUrl ? (
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            className="w-10 h-10 object-cover border border-[#1E293B] shrink-0"
                          />
                        ) : (
                          <div className="w-10 h-10 border border-[#1E293B] bg-[#0D1321] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">{p.name}</p>
                          <p className="text-[10px] text-[#94A3B8] truncate font-mono">
                            {p.sku} · Stock {p.stock}
                          </p>
                          <p className="text-xs font-mono font-bold text-[#FF7A18] tabular-nums">
                            ₹{p.priceInr.toLocaleString('en-IN')}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={p.stock <= 0}
                        onClick={() => addProductToBill(p)}
                        className="px-2.5 py-1.5 bg-[#FF7A18] text-white text-[11px] font-semibold hover:bg-[#EA6A0E] disabled:bg-[#334155] disabled:text-[#64748B] shrink-0"
                      >
                        + Bill
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Right: Bill Builder + Pincode-Wise Delivery + Payment */}
              <div className="lg:col-span-5 bg-[#0D1321] border border-[#1E293B] p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-[#1E293B] pb-2.5">
                  <span className="text-xs font-bold uppercase tracking-wide text-white flex items-center gap-1.5">
                    <Receipt className="w-4 h-4 text-[#FF7A18]" />
                    Active Invoice Builder
                  </span>
                  {billItems.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setBillItems([])}
                      className="text-[11px] text-[#94A3B8] hover:text-[#F87171]"
                    >
                      Clear All
                    </button>
                  )}
                </div>

                {billError && (
                  <div className="p-2.5 bg-[#2A1215] border border-[#EF4444]/60 text-xs text-[#FCA5A5]">
                    {billError}
                  </div>
                )}

                {billItems.length === 0 ? (
                  <div className="p-4 bg-[#101726] border border-[#1E293B] text-xs text-[#94A3B8] text-center">
                    Scan a barcode or tap <strong className="text-white">+ Bill</strong> on any item.
                  </div>
                ) : (
                  <div className="divide-y divide-[#1E293B] max-h-44 overflow-y-auto border border-[#1E293B] bg-[#101726] px-2.5">
                    {billItems.map((item) => {
                      const key = item.variantKey || item.productId;
                      return (
                        <div key={key} className="py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0 flex-1">
                            <p className="font-medium text-white truncate">{item.name}</p>
                            <p className="text-[10px] text-[#94A3B8] font-mono">{item.sku}</p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateBillQty(key, -1)}
                              className="w-5 h-5 border border-[#334155] flex items-center justify-center text-white"
                            >
                              <Minus className="w-2.5 h-2.5" />
                            </button>
                            <span className="font-mono w-5 text-center tabular-nums text-white">{item.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateBillQty(key, 1)}
                              className="w-5 h-5 border border-[#334155] flex items-center justify-center text-white"
                            >
                              <Plus className="w-2.5 h-2.5" />
                            </button>
                            <span className="font-mono w-16 text-right tabular-nums text-[#FDBA74] font-semibold">
                              ₹{(item.priceInr * item.quantity).toLocaleString('en-IN')}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateBillQty(key, -item.quantity)}
                              aria-label="Remove item"
                              className="p-0.5 text-[#64748B] hover:text-[#F87171]"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <form onSubmit={(e) => void handleGenerateBill(e)} className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Customer Name"
                      className="px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white focus:outline-none focus:border-[#FF7A18]"
                    />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Mobile / WhatsApp"
                      className="px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs font-mono text-white focus:outline-none focus:border-[#FF7A18]"
                    />
                  </div>

                  {/* Pincode-Wise Delivery Lookup Box */}
                  <div className="p-3 bg-[#101726] border border-[#1E293B] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="erp-dialog-pincode" className="text-[11px] font-semibold text-white flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-[#FF7A18]" />
                        Pincode-Wise Delivery Check
                      </label>
                      <button
                        type="button"
                        onClick={() => setTab('pincode')}
                        className="text-[10px] text-[#FF7A18] underline"
                      >
                        Manage Zones
                      </button>
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        id="erp-dialog-pincode"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={pincode}
                        onChange={(e) => {
                          setPincode(e.target.value.replace(/\D/g, '').slice(0, 6));
                          setDeliveryOverride(null);
                        }}
                        placeholder="6-digit Pincode (e.g. 485001)"
                        className="w-36 px-2.5 py-1.5 bg-[#0D1321] border border-[#334155] text-xs font-mono text-white focus:outline-none focus:border-[#FF7A18]"
                      />
                      <div className="flex gap-1 flex-wrap items-center">
                        {['485001', '486001', '462001'].map((pin) => (
                          <button
                            key={pin}
                            type="button"
                            onClick={() => {
                              setPincode(pin);
                              setDeliveryOverride(null);
                            }}
                            className={`px-2 py-1 text-[10px] font-mono border ${
                              pincode === pin
                                ? 'border-[#FF7A18] text-[#FF7A18] bg-[#FF7A18]/10'
                                : 'border-[#1E293B] text-[#94A3B8]'
                            }`}
                          >
                            {pin}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div
                      className={`p-2 text-[11px] border ${
                        !pincodeResult.rule.serviceable
                          ? 'bg-[#2A1215] border-[#EF4444]/60 text-[#FCA5A5]'
                          : pincodeResult.valid
                            ? 'bg-[#0B1D14] border-[#22C55E]/40 text-[#86EFAC]'
                            : 'bg-[#0D1321] border-[#1E293B] text-[#94A3B8]'
                      }`}
                    >
                      {!pincodeResult.rule.serviceable ? (
                        <p className="font-semibold">
                          PIN {pincode}: Delivery unavailable ({pincodeResult.rule.zoneName})
                        </p>
                      ) : (
                        <div className="space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold flex items-center gap-1">
                              <Truck className="w-3 h-3" />
                              {pincodeResult.rule.zoneName}
                            </span>
                            <span className="font-mono font-bold text-white">
                              {shippingInr === 0 ? 'FREE' : `₹${shippingInr}`}
                            </span>
                          </div>
                          <p className="text-[10px] opacity-90">
                            {pincodeResult.rule.courierName} · {pincodeResult.rule.etaLabel} · COD:{' '}
                            {pincodeResult.rule.codAvailable ? 'Yes' : 'Prepaid Only'}
                            {pincodeResult.amountLeftForFree > 0 &&
                              ` · Add ₹${pincodeResult.amountLeftForFree.toLocaleString('en-IN')} for Free Delivery`}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>

                  <input
                    type="text"
                    value={shippingAddress}
                    onChange={(e) => setShippingAddress(e.target.value)}
                    placeholder="Billing / Delivery Street Address"
                    className="w-full px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white focus:outline-none focus:border-[#FF7A18]"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={deliveryType}
                      onChange={(e) => setDeliveryOverride(e.target.value as DeliveryType)}
                      className="px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white"
                    >
                      <option value="SATNA_LOCAL">Satna Local / Pickup</option>
                      <option value="COURIER">Courier Dispatch</option>
                    </select>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white"
                    >
                      <option value="UPI_QR">UPI QR Code</option>
                      <option value="QR_SCAN">QR Scan Pay</option>
                      <option value="CASH">Cash Counter</option>
                      <option value="CARD">Card / POS</option>
                      <option value="COD">Cash on Delivery (COD)</option>
                    </select>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <label className="inline-flex items-center gap-1.5 text-[#CBD5E1]">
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
                      placeholder="UTR / Ref (optional)"
                      className="w-36 px-2 py-1 bg-[#101726] border border-[#1E293B] text-[11px] font-mono text-white"
                    />
                  </div>

                  {(paymentMethod === 'UPI_QR' || paymentMethod === 'QR_SCAN') && totalInr > 0 && (
                    <div className="p-2.5 bg-[#101726] border border-[#1E293B] flex items-center gap-3">
                      <div className="p-1 bg-white shrink-0">
                        <QRCodeSVG value={posUpiUri} size={62} level="M" />
                      </div>
                      <div className="text-[11px] text-[#94A3B8]">
                        <p className="font-semibold text-white flex items-center gap-1">
                          <QrCode className="w-3 h-3 text-[#FF7A18]" />
                          Scan UPI QR · ₹{totalInr.toLocaleString('en-IN')}
                        </p>
                        <p className="font-mono">{storeSettings.upiId}</p>
                      </div>
                    </div>
                  )}

                  {/* Quick Coupons */}
                  <div className="p-2.5 bg-[#101726] border border-[#1E293B] space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-white flex items-center gap-1">
                        <Tag className="w-3 h-3 text-[#FF7A18]" /> Coupon Code
                      </span>
                      {discountInr > 0 && couponResolution.appliedCode && (
                        <button
                          type="button"
                          onClick={() => {
                            setAppliedCouponCode('');
                            setCouponEntry('');
                          }}
                          className="text-[10px] text-[#F87171] underline"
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
                        className="flex-1 px-2 py-1 bg-[#0D1321] border border-[#334155] text-[11px] font-mono uppercase text-white"
                      />
                      <button
                        type="button"
                        onClick={() => setAppliedCouponCode(couponEntry.trim())}
                        className="px-2.5 py-1 border border-[#334155] bg-[#161F33] text-[11px] text-white"
                      >
                        Apply
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {COUPON_TIERS.map((tier) => {
                        const eligible = subtotalInr >= tier.minPurchaseInr;
                        const active = couponResolution.appliedCode === tier.code && discountInr > 0;
                        return (
                          <button
                            key={tier.code}
                            type="button"
                            disabled={!eligible && !active}
                            onClick={() => {
                              setAppliedCouponCode(active ? '' : tier.code);
                              setCouponEntry(active ? '' : tier.code);
                            }}
                            className={`px-2 py-0.5 text-[10px] font-mono border ${
                              active
                                ? 'border-[#22C55E] text-[#4ADE80] bg-[#0B1D14]'
                                : eligible
                                  ? 'border-[#334155] text-[#E2E8F0]'
                                  : 'border-[#1E293B] text-[#64748B] opacity-60'
                            }`}
                          >
                            {tier.code} ({tier.title})
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Summary Breakdown */}
                  <div className="p-3 bg-[#101726] border border-[#1E293B] space-y-1 text-xs tabular-nums">
                    <div className="flex justify-between text-[#94A3B8]">
                      <span>Subtotal</span>
                      <span className="font-mono text-white">₹{subtotalInr.toLocaleString('en-IN')}</span>
                    </div>
                    {discountInr > 0 && (
                      <div className="flex justify-between text-[#4ADE80]">
                        <span>Discount ({couponResolution.appliedCode})</span>
                        <span className="font-mono">-₹{discountInr.toLocaleString('en-IN')}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-[#94A3B8]">
                      <span>
                        {includeGst ? 'Handloom GST (5%)' : 'GST (0%)'}{' '}
                        <button
                          type="button"
                          onClick={() => setIncludeGst((p) => !p)}
                          className="text-[#FF7A18] underline ml-1"
                        >
                          {includeGst ? 'Remove' : 'Add 5%'}
                        </button>
                      </span>
                      <span className="font-mono text-white">₹{gstInr.toLocaleString('en-IN')}</span>
                    </div>
                    <div className="flex justify-between text-[#94A3B8]">
                      <span>Delivery (PIN {pincode || '—'})</span>
                      <span className="font-mono text-white">
                        {shippingInr === 0 ? 'FREE' : `₹${shippingInr.toLocaleString('en-IN')}`}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm font-bold pt-1.5 border-t border-[#1E293B]">
                      <span className="text-white">Grand Total</span>
                      <span className="font-mono text-[#FF7A18]">₹{totalInr.toLocaleString('en-IN')}</span>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submittingBill || billItems.length === 0}
                    className="w-full py-2.5 bg-[#FF7A18] text-white text-xs font-bold uppercase tracking-wide hover:bg-[#EA6A0E] disabled:bg-[#334155] disabled:text-[#64748B] flex items-center justify-center gap-1.5"
                  >
                    {paymentMethod === 'CASH' ? <Banknote className="w-4 h-4" /> : <CreditCard className="w-4 h-4" />}
                    {submittingBill
                      ? 'Saving Invoice...'
                      : markPaidNow
                        ? 'Generate Paid Shop Bill'
                        : 'Generate Bill (Pending Payment)'}
                  </button>
                </form>

                {/* Latest Generated Invoice Bar */}
                {createdOrder && (
                  <div className="p-3 bg-[#0B1D14] border border-[#22C55E] space-y-2.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[#4ADE80] flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {createdOrder.invoiceNumber} · {createdOrder.paymentStatus}
                      </span>
                      <span className="font-mono font-bold text-white">
                        ₹{createdOrder.totalInr.toLocaleString('en-IN')}
                      </span>
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="tel"
                        value={invoiceMobile}
                        onChange={(e) => setInvoiceMobile(e.target.value)}
                        placeholder="10-digit WhatsApp mobile"
                        className="flex-1 px-2.5 py-1.5 bg-[#0D1321] border border-[#22C55E]/50 text-xs font-mono text-white"
                      />
                      <button
                        type="button"
                        disabled={sendingPdf}
                        onClick={() => void handleSendCreatedPdf(false)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#16A34A] text-white font-semibold"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        {sendingPdf ? '...' : 'WhatsApp'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleSendCreatedPdf(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#101726] border border-[#22C55E]/50 text-[#86EFAC]"
                      >
                        <Share2 className="w-3 h-3" /> Share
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
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#101726] border border-[#22C55E]/50 text-[#86EFAC]"
                      >
                        <FileDown className="w-3 h-3" /> PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewOrder(createdOrder);
                          setPreviewContact(createdContact);
                        }}
                        className="px-2.5 py-1 bg-[#101726] border border-[#334155] text-white"
                      >
                        Preview
                      </button>
                    </div>
                    {waResult && (
                      <a
                        href={waResult.waChatUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4ADE80] underline"
                      >
                        Open WhatsApp Chat (+{waResult.targetPhone}) →
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============ TAB 2: PINCODE-WISE DELIVERY MANAGER ============ */}
          {tab === 'pincode' && (
            <div className="space-y-4">
              {/* Live Pincode Rate Checker */}
              <div className="bg-[#0D1321] border border-[#1E293B] p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                <div className="lg:col-span-5 space-y-1">
                  <h3 className="text-sm font-bold text-white uppercase tracking-wide flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-[#FF7A18]" />
                    Live Pincode Delivery Rate Tester
                  </h3>
                  <p className="text-[11px] text-[#94A3B8]">
                    Test any 6-digit Indian pincode and bill amount. Exact 6-digit rules override prefixes (e.g. 485001 &gt; 485 &gt; *).
                  </p>
                </div>
                <div className="lg:col-span-7 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={testPincode}
                    onChange={(e) => setTestPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Pincode"
                    className="w-28 px-3 py-2 bg-[#101726] border border-[#334155] text-xs font-mono text-white"
                  />
                  <input
                    type="number"
                    min={0}
                    value={testAmount}
                    onChange={(e) => setTestAmount(e.target.value)}
                    placeholder="Order ₹"
                    className="w-28 px-3 py-2 bg-[#101726] border border-[#334155] text-xs font-mono text-white"
                  />
                  <div className="flex-1 min-w-[200px] px-3 py-2 bg-[#101726] border border-[#1E293B] text-xs">
                    {!isValidIndianPincode(testPincode) ? (
                      <span className="text-[#94A3B8]">Enter a valid 6-digit pincode</span>
                    ) : !testLookup.rule.serviceable ? (
                      <span className="text-[#F87171] font-semibold">
                        Not serviceable ({testLookup.rule.zoneName})
                      </span>
                    ) : (
                      <span className="text-[#4ADE80]">
                        <strong>{testLookup.rule.zoneName}</strong> ·{' '}
                        {testLookup.shippingInr === 0 ? 'FREE' : `₹${testLookup.shippingInr}`} ·{' '}
                        {testLookup.rule.etaLabel} · COD: {testLookup.rule.codAvailable ? 'Yes' : 'No'}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                {/* Add / Edit Rule Form */}
                <form
                  onSubmit={(e) => void handleSaveRule(e)}
                  className="lg:col-span-4 bg-[#0D1321] border border-[#1E293B] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-[#1E293B] pb-2">
                    <h4 className="text-xs font-bold uppercase tracking-wide text-white">
                      {editingRuleId ? 'Edit Pincode Zone' : 'Add Pincode Delivery Zone'}
                    </h4>
                    {editingRuleId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRuleId(null);
                          setRuleForm(EMPTY_RULE_FORM);
                        }}
                        className="text-[11px] text-[#94A3B8] hover:text-white"
                      >
                        Cancel
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-1">
                        Pincode / Prefix / *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={6}
                        value={ruleForm.pincodePrefix}
                        onChange={(e) =>
                          setRuleForm((f) => ({
                            ...f,
                            pincodePrefix: e.target.value.replace(/[^0-9*]/g, '').slice(0, 6),
                          }))
                        }
                        placeholder="485001 or 485"
                        className="w-full px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs font-mono text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-1">Mode</label>
                      <select
                        value={ruleForm.deliveryType}
                        onChange={(e) =>
                          setRuleForm((f) => ({
                            ...f,
                            deliveryType: e.target.value as DeliveryType,
                          }))
                        }
                        className="w-full px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white"
                      >
                        <option value="SATNA_LOCAL">Local Rider</option>
                        <option value="COURIER">Courier</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-1">Zone / City Name</label>
                    <input
                      type="text"
                      required
                      value={ruleForm.zoneName}
                      onChange={(e) => setRuleForm((f) => ({ ...f, zoneName: e.target.value }))}
                      placeholder="e.g. Maihar Town, Rewa City"
                      className="w-full px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-1">Courier / Rider Partner</label>
                    <input
                      type="text"
                      required
                      value={ruleForm.courierName}
                      onChange={(e) => setRuleForm((f) => ({ ...f, courierName: e.target.value }))}
                      placeholder="e.g. Delhivery Express, DTDC"
                      className="w-full px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-1">Charge (₹)</label>
                      <input
                        type="number"
                        min={0}
                        max={5000}
                        value={ruleForm.chargeInr}
                        onChange={(e) => setRuleForm((f) => ({ ...f, chargeInr: e.target.value }))}
                        className="w-full px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs font-mono text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-1">Free Above (₹)</label>
                      <input
                        type="number"
                        min={0}
                        max={500000}
                        value={ruleForm.freeAboveInr}
                        onChange={(e) => setRuleForm((f) => ({ ...f, freeAboveInr: e.target.value }))}
                        className="w-full px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs font-mono text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-1">ETA Label</label>
                      <input
                        type="text"
                        value={ruleForm.etaLabel}
                        onChange={(e) => setRuleForm((f) => ({ ...f, etaLabel: e.target.value }))}
                        placeholder="1–2 Days"
                        className="w-full px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#94A3B8] mb-1">ETA (Minutes)</label>
                      <input
                        type="number"
                        min={10}
                        max={43200}
                        value={ruleForm.etaMinutes}
                        onChange={(e) => setRuleForm((f) => ({ ...f, etaMinutes: e.target.value }))}
                        className="w-full px-2.5 py-2 bg-[#101726] border border-[#1E293B] text-xs font-mono text-white"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-[#CBD5E1]">
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={ruleForm.codAvailable}
                        onChange={(e) => setRuleForm((f) => ({ ...f, codAvailable: e.target.checked }))}
                      />
                      COD Allowed
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={ruleForm.serviceable}
                        onChange={(e) => setRuleForm((f) => ({ ...f, serviceable: e.target.checked }))}
                      />
                      Serviceable
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={savingRule}
                    className="w-full py-2.5 bg-[#FF7A18] text-white text-xs font-bold uppercase hover:bg-[#EA6A0E] disabled:opacity-50"
                  >
                    {savingRule ? 'Saving...' : editingRuleId ? 'Update Zone' : 'Save Delivery Zone'}
                  </button>
                </form>

                {/* Active Rules Table */}
                <div className="lg:col-span-8 bg-[#0D1321] border border-[#1E293B] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wide text-white">
                        Active Pincode-Wise Delivery Zones ({activeRules.length})
                      </h4>
                      <p className="text-[11px] text-[#94A3B8]">
                        {pincodeRules.length > 0
                          ? 'Synced live from Firestore to Shop Billing & Customer Checkout.'
                          : 'Showing starter defaults — click Load Default Zones to save & customize in Firestore.'}
                      </p>
                    </div>
                    {pincodeRules.length === 0 && (
                      <button
                        type="button"
                        disabled={seedingRules}
                        onClick={() => void handleSeedDefaultRules()}
                        className="px-3 py-1.5 bg-[#161F33] border border-[#FF7A18] text-[#FF7A18] text-xs font-semibold hover:bg-[#FF7A18] hover:text-white"
                      >
                        {seedingRules ? 'Loading...' : 'Save Default Zones to Cloud'}
                      </button>
                    )}
                  </div>

                  <div className="overflow-x-auto border border-[#1E293B]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#101726] text-[#94A3B8] uppercase text-[10px]">
                        <tr>
                          <th className="p-2.5">Pincode</th>
                          <th className="p-2.5">Zone &amp; Courier</th>
                          <th className="p-2.5 text-right">Fee</th>
                          <th className="p-2.5 text-right">Free Above</th>
                          <th className="p-2.5">ETA</th>
                          <th className="p-2.5 text-center">COD</th>
                          <th className="p-2.5 text-center">Active</th>
                          <th className="p-2.5 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1E293B]">
                        {activeRules.map((rule) => {
                          const isDefaultOnly = pincodeRules.length === 0;
                          return (
                            <tr key={rule.id} className="hover:bg-[#101726]">
                              <td className="p-2.5 font-mono font-bold text-[#FF7A18]">
                                {rule.pincodePrefix === '*' ? '* (All India)' : rule.pincodePrefix}
                              </td>
                              <td className="p-2.5">
                                <p className="font-semibold text-white">{rule.zoneName}</p>
                                <p className="text-[10px] text-[#94A3B8]">
                                  {rule.courierName} · {rule.deliveryType === 'SATNA_LOCAL' ? 'Local' : 'Courier'}
                                </p>
                              </td>
                              <td className="p-2.5 text-right font-mono text-white">
                                {rule.chargeInr === 0 ? 'FREE' : `₹${rule.chargeInr}`}
                              </td>
                              <td className="p-2.5 text-right font-mono text-[#94A3B8]">
                                {rule.freeAboveInr > 0 ? `₹${rule.freeAboveInr.toLocaleString('en-IN')}` : '—'}
                              </td>
                              <td className="p-2.5 text-[11px] text-[#CBD5E1] whitespace-nowrap">
                                {rule.etaLabel}
                              </td>
                              <td className="p-2.5 text-center">
                                <button
                                  type="button"
                                  disabled={isDefaultOnly}
                                  onClick={() => void handleToggleRuleField(rule, 'codAvailable')}
                                  className={`px-2 py-0.5 text-[10px] font-mono border ${
                                    rule.codAvailable
                                      ? 'border-[#22C55E]/50 text-[#4ADE80] bg-[#0B1D14]'
                                      : 'border-[#334155] text-[#94A3B8]'
                                  } disabled:opacity-60`}
                                >
                                  {rule.codAvailable ? 'ON' : 'OFF'}
                                </button>
                              </td>
                              <td className="p-2.5 text-center">
                                <button
                                  type="button"
                                  disabled={isDefaultOnly}
                                  onClick={() => void handleToggleRuleField(rule, 'serviceable')}
                                  className={`px-2 py-0.5 text-[10px] font-mono border ${
                                    rule.serviceable
                                      ? 'border-[#22C55E]/50 text-[#4ADE80] bg-[#0B1D14]'
                                      : 'border-[#EF4444]/50 text-[#F87171] bg-[#2A1215]'
                                  } disabled:opacity-60`}
                                >
                                  {rule.serviceable ? 'YES' : 'NO'}
                                </button>
                              </td>
                              <td className="p-2.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRuleId(isDefaultOnly ? null : rule.id);
                                    setRuleForm({
                                      id: rule.id,
                                      pincodePrefix: rule.pincodePrefix,
                                      zoneName: rule.zoneName,
                                      deliveryType: rule.deliveryType,
                                      courierName: rule.courierName,
                                      chargeInr: String(rule.chargeInr),
                                      freeAboveInr: String(rule.freeAboveInr),
                                      etaLabel: rule.etaLabel,
                                      etaMinutes: String(rule.etaMinutes),
                                      codAvailable: rule.codAvailable,
                                      serviceable: rule.serviceable,
                                      createdAt: 'createdAt' in rule ? (rule.createdAt || null) : null,
                                    });
                                  }}
                                  className="p-1 text-[#94A3B8] hover:text-white mr-1"
                                  aria-label="Edit rule"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                {!isDefaultOnly && isFullAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteRule(rule)}
                                    className="p-1 text-[#94A3B8] hover:text-[#F87171]"
                                    aria-label="Delete rule"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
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

          {/* ============ TAB 3: INVOICES & BILLS LEDGER ============ */}
          {tab === 'invoices' && (
            <div className="bg-[#0D1321] border border-[#1E293B] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={invoiceSearch}
                    onChange={(e) => setInvoiceSearch(e.target.value)}
                    placeholder="Search invoice #, customer, order #, courier..."
                    className="w-full pl-8 pr-3 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white focus:outline-none focus:border-[#FF7A18]"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(['ALL', 'PAID', 'PENDING', 'SATNA_LOCAL', 'COURIER'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setInvoiceFilter(f)}
                      className={`px-2.5 py-1.5 text-[11px] font-medium border ${
                        invoiceFilter === f
                          ? 'bg-[#FF7A18] text-white border-[#FF7A18]'
                          : 'bg-[#101726] text-[#94A3B8] border-[#1E293B]'
                      }`}
                    >
                      {f.replace('_', ' ')}
                    </button>
                  ))}
                </div>
              </div>

              <div className="overflow-x-auto border border-[#1E293B]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#101726] text-[#94A3B8] uppercase text-[10px]">
                    <tr>
                      <th className="p-2.5">Invoice / Order</th>
                      <th className="p-2.5">Customer</th>
                      <th className="p-2.5">Delivery</th>
                      <th className="p-2.5 text-right">Amount</th>
                      <th className="p-2.5 text-center">Payment</th>
                      <th className="p-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B]">
                    {filteredInvoices.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-6 text-center text-[#94A3B8]">
                          No invoices match your filter.
                        </td>
                      </tr>
                    ) : (
                      filteredInvoices.slice(0, 50).map((ord) => (
                        <tr key={ord.id} className="hover:bg-[#101726]">
                          <td className="p-2.5 font-mono">
                            <p className="font-bold text-white">{ord.invoiceNumber}</p>
                            <p className="text-[10px] text-[#94A3B8]">{ord.orderNumber}</p>
                          </td>
                          <td className="p-2.5">
                            <p className="font-medium text-white">{ord.customerName}</p>
                            <p className="text-[10px] text-[#94A3B8]">
                              {ord.items.length} item(s) · {ord.paymentMethod}
                            </p>
                          </td>
                          <td className="p-2.5 text-[11px] text-[#CBD5E1]">
                            <p>{ord.deliveryType === 'SATNA_LOCAL' ? 'Satna Local' : 'Courier'}</p>
                            <p className="text-[10px] text-[#94A3B8]">
                              {ord.courierName || 'Standard'} · {ord.shippingInr === 0 ? 'FREE' : `₹${ord.shippingInr}`}
                            </p>
                          </td>
                          <td className="p-2.5 text-right font-mono font-bold text-[#FF7A18] tabular-nums">
                            ₹{(ord.totalInr || 0).toLocaleString('en-IN')}
                          </td>
                          <td className="p-2.5 text-center">
                            <span
                              className={`px-2 py-0.5 text-[10px] font-mono border ${
                                ord.paymentStatus === 'PAID'
                                  ? 'border-[#22C55E]/50 text-[#4ADE80] bg-[#0B1D14]'
                                  : 'border-[#F59E0B]/50 text-[#FBBF24] bg-[#261D0D]'
                              }`}
                            >
                              {ord.paymentStatus}
                            </span>
                          </td>
                          <td className="p-2.5 text-right whitespace-nowrap space-x-1">
                            {ord.paymentStatus === 'PENDING' && (
                              <button
                                type="button"
                                disabled={busyOrderId === ord.id}
                                onClick={() => void handleMarkOrderPaid(ord)}
                                className="px-2 py-1 bg-[#16A34A] text-white text-[10px] font-semibold"
                              >
                                Mark Paid
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busyOrderId === ord.id}
                              onClick={() => void handleOpenPreviewOrder(ord)}
                              className="px-2 py-1 bg-[#161F33] border border-[#334155] text-white text-[10px]"
                            >
                              Preview
                            </button>
                            <button
                              type="button"
                              disabled={busyOrderId === ord.id}
                              onClick={() => void handleDownloadLedgerPdf(ord)}
                              className="px-2 py-1 bg-[#161F33] border border-[#334155] text-[#CBD5E1] text-[10px]"
                            >
                              PDF
                            </button>
                            <button
                              type="button"
                              disabled={busyOrderId === ord.id}
                              onClick={() => void handleSendLedgerWhatsApp(ord)}
                              className="px-2 py-1 bg-[#0B1D14] border border-[#22C55E]/50 text-[#4ADE80] text-[10px]"
                            >
                              WA
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ============ TAB 4: GST CALCULATOR, DEFAULT TAX & QUICK UPI QR ============ */}
          {tab === 'gst' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* GST Calculator & Default Preference */}
              <div className="bg-[#0D1321] border border-[#1E293B] p-5 space-y-4">
                <div className="border-b border-[#1E293B] pb-3">
                  <h3 className="text-sm font-bold text-white uppercase tracking-wide flex items-center gap-1.5">
                    <Calculator className="w-4 h-4 text-[#FF7A18]" />
                    GST Calculator &amp; Counter Tax Default
                  </h3>
                  <p className="text-[11px] text-[#94A3B8] mt-0.5">
                    Calculate CGST/SGST splits for sarees, lehengas, or kurtis and set your default billing GST toggle.
                  </p>
                </div>

                <div className="p-3 bg-[#101726] border border-[#1E293B] flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold text-white">Default Shop Bill GST (5%)</p>
                    <p className="text-[11px] text-[#94A3B8]">
                      Applies automatically when opening new POS counter bills.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !defaultGstPref;
                      setDefaultGstPref(next);
                      setIncludeGst(next);
                      saveDefaultGstEnabled(next);
                      onNotify(`Default billing GST set to ${next ? '5% Enabled' : '0% Disabled'}.`);
                    }}
                    className={`px-3 py-1.5 text-xs font-mono font-bold border ${
                      defaultGstPref
                        ? 'bg-[#0B1D14] border-[#22C55E] text-[#4ADE80]'
                        : 'bg-[#161F33] border-[#334155] text-[#94A3B8]'
                    }`}
                  >
                    {defaultGstPref ? '5% ON' : '0% OFF'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-1">Amount (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={gstCalcAmount}
                      onChange={(e) => setGstCalcAmount(e.target.value)}
                      className="w-full px-3 py-2 bg-[#101726] border border-[#1E293B] text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-1">GST Rate</label>
                    <select
                      value={gstCalcRate}
                      onChange={(e) => setGstCalcRate(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-[#101726] border border-[#1E293B] text-xs font-mono text-white"
                    >
                      <option value={5}>5% (Handloom)</option>
                      <option value={12}>12% (Apparel)</option>
                      <option value={18}>18% (Services)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-1">Mode</label>
                    <select
                      value={gstCalcMode}
                      onChange={(e) => setGstCalcMode(e.target.value as 'exclusive' | 'inclusive')}
                      className="w-full px-3 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white"
                    >
                      <option value="exclusive">Exclusive (+GST)</option>
                      <option value="inclusive">Inclusive</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="p-3 bg-[#101726] border border-[#1E293B]">
                    <p className="text-[10px] text-[#94A3B8]">Taxable Base</p>
                    <p className="font-mono text-sm font-bold text-white mt-0.5">
                      ₹{gstCalcBreakdown.base.toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="p-3 bg-[#101726] border border-[#1E293B]">
                    <p className="text-[10px] text-[#94A3B8]">CGST ({gstCalcRate / 2}%)</p>
                    <p className="font-mono text-sm font-bold text-[#FBBF24] mt-0.5">
                      ₹{Math.round(gstCalcBreakdown.tax / 2).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="p-3 bg-[#101726] border border-[#1E293B]">
                    <p className="text-[10px] text-[#94A3B8]">SGST ({gstCalcRate / 2}%)</p>
                    <p className="font-mono text-sm font-bold text-[#FBBF24] mt-0.5">
                      ₹{(gstCalcBreakdown.tax - Math.round(gstCalcBreakdown.tax / 2)).toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="p-3 bg-[#101726] border border-[#FF7A18]/50">
                    <p className="text-[10px] text-[#FDBA74]">Total Bill</p>
                    <p className="font-mono text-sm font-bold text-[#FF7A18] mt-0.5">
                      ₹{gstCalcBreakdown.total.toLocaleString('en-IN')}
                    </p>
                  </div>
                </div>
              </div>

              {/* Standalone Quick Counter UPI QR Generator */}
              <div className="bg-[#0D1321] border border-[#1E293B] p-5 space-y-4">
                <div className="border-b border-[#1E293B] pb-3">
                  <h3 className="text-sm font-bold text-white uppercase tracking-wide flex items-center gap-1.5">
                    <QrCode className="w-4 h-4 text-[#FF7A18]" />
                    Instant Counter UPI QR Collector
                  </h3>
                  <p className="text-[11px] text-[#94A3B8] mt-0.5">
                    Generate a scannable payment QR for any custom amount (alteration, advance, or express sale).
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-1">Amount (₹)</label>
                    <input
                      type="number"
                      min={0}
                      value={quickQrAmount}
                      onChange={(e) => setQuickQrAmount(e.target.value)}
                      className="w-full px-3 py-2 bg-[#101726] border border-[#1E293B] text-xs font-mono text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-[#94A3B8] mb-1">Payment Note</label>
                    <input
                      type="text"
                      value={quickQrNote}
                      onChange={(e) => setQuickQrNote(e.target.value)}
                      className="w-full px-3 py-2 bg-[#101726] border border-[#1E293B] text-xs text-white"
                    />
                  </div>
                </div>

                <div className="p-4 bg-[#101726] border border-[#1E293B] flex flex-col sm:flex-row items-center gap-4">
                  <div className="p-2.5 bg-white shrink-0">
                    <QRCodeSVG value={standaloneUpiUri} size={136} level="M" />
                  </div>
                  <div className="space-y-1 text-center sm:text-left">
                    <p className="text-xs text-[#94A3B8]">Payable to {storeSettings.storeName}</p>
                    <p className="font-mono text-2xl font-bold text-[#FF7A18]">
                      ₹{Math.round(Math.max(0, Number(quickQrAmount) || 0)).toLocaleString('en-IN')}
                    </p>
                    <p className="font-mono text-xs text-white">{storeSettings.upiId}</p>
                    <p className="text-[11px] text-[#64748B]">{quickQrNote || 'Counter Sale'}</p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ============ TAB 5: DAILY & MONTHLY SALES REPORTS ============ */}
          {tab === 'reports' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {(
                [
                  { mode: 'daily' as const, title: 'Daily Billing Report', summary: dailySummary, value: dailyDate, onChange: setDailyDate, type: 'date' },
                  { mode: 'monthly' as const, title: 'Monthly Billing Report', summary: monthlySummary, value: monthlyMonth, onChange: setMonthlyMonth, type: 'month' },
                ]
              ).map((rep) => (
                <div key={rep.mode} className="bg-[#0D1321] border border-[#1E293B] p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
                    <div>
                      <h3 className="text-sm font-bold text-white uppercase tracking-wide">
                        {rep.title}
                      </h3>
                      <p className="text-[11px] text-[#94A3B8]">{rep.summary.label}</p>
                    </div>
                    <input
                      type={rep.type}
                      value={rep.value}
                      onChange={(e) => rep.onChange(e.target.value)}
                      className="px-2.5 py-1.5 bg-[#101726] border border-[#334155] text-xs font-mono text-white"
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="p-3 bg-[#101726] border border-[#1E293B]">
                      <p className="text-[10px] text-[#94A3B8]">Orders</p>
                      <p className="font-mono text-lg font-bold text-white mt-0.5">{rep.summary.totalOrders}</p>
                    </div>
                    <div className="p-3 bg-[#101726] border border-[#1E293B]">
                      <p className="text-[10px] text-[#94A3B8]">Collected</p>
                      <p className="font-mono text-lg font-bold text-[#4ADE80] mt-0.5">
                        ₹{Math.round(rep.summary.collectedRevenueInr).toLocaleString('en-IN')}
                      </p>
                    </div>
                    <div className="p-3 bg-[#101726] border border-[#1E293B]">
                      <p className="text-[10px] text-[#94A3B8]">Pending</p>
                      <p className="font-mono text-lg font-bold text-[#FBBF24] mt-0.5">
                        ₹{Math.round(rep.summary.pendingAmountInr).toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const file = downloadSalesReportCsv(
                          rep.summary,
                          rep.mode,
                          storeSettings.storeName || 'SARI-KA'
                        );
                        onNotify(`Downloaded ${file}.`);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-[#16A34A] text-white text-xs font-semibold hover:bg-[#15803D]"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5" />
                      Download Excel (CSV)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const file = downloadSalesReportPdf(rep.summary, rep.mode, storeSettings);
                        onNotify(`Downloaded ${file}.`);
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-[#FF7A18] text-white text-xs font-semibold hover:bg-[#EA6A0E]"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Download PDF Report
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showScanner && (
        <BarcodeScannerModal
          title="Scan Barcode for Shop Billing"
          subtitle="Scan product barcode to add directly into active bill."
          submitLabel="Add to Bill"
          onDetected={(code) => {
            setShowScanner(false);
            handleLookupBarcode(code);
          }}
          onClose={() => setShowScanner(false)}
        />
      )}

      {previewOrder && (
        <InvoiceModal
          order={previewOrder}
          contact={previewContact}
          storeSettings={storeSettings}
          onClose={() => setPreviewOrder(null)}
        />
      )}
    </div>,
    document.body
  );
};
